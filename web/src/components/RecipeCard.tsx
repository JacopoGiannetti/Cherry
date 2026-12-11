import { forwardRef, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Link } from 'wouter';
import type { Recipe } from '../lib/types';
import { minutes } from '../lib/kitchen';
import { Icon } from './Icon';
import { fadeIn, seen as seenPhoto } from '../lib/img';

const STAGE: Record<string, string> = { queued: 'In queue', reading: 'Opening the post', watching: 'Watching the video' };

// Le card già viste non rientrano con l'animazione: tornando al ricettario è tutto fermo, come lo avevi lasciato.
const seen = new Set<string>();

/** Foto verticale con nome e dettagli sopra. La foto è la stessa che diventa la pagina. */
export const RecipeCard = forwardRef<HTMLDivElement, { recipe: Recipe; index?: number }>(function RecipeCard({ recipe, index = 0 }, ref) {
  const importing = recipe.status === 'importing';
  const failed = recipe.status === 'failed';
  const video = (recipe.segments?.length || 0) >= 2;
  const first = !seen.has(recipe.id);
  seen.add(recipe.id);
  const meta = [minutes(recipe.cookMinutes), recipe.cuisine].filter(Boolean).join(' · ');
  return (
    <motion.div ref={ref} layout initial={first ? { opacity: 0, y: 12 } : false} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index, 6) * 0.035, ease: [0.2, 0.8, 0.2, 1] }}>
      <Link href={`/r/${recipe.id}`} state={{ from: 'library' }} className="card">
        <div className="card__img">
          {recipe.imageUrl && !importing ? <img src={recipe.imageUrl} alt="" loading={index < 8 || seenPhoto(recipe.imageUrl) ? 'eager' : 'lazy'} {...fadeIn(recipe.imageUrl)} /> : <span className="shimmer card__ph" />}
          {importing && <span className="card__busy"><span className="spinner" /></span>}
          {!importing && !failed && video && <span className="card__tag"><Icon name="play" size={10} fill="currentColor" stroke={0} />{recipe.segments!.length}</span>}
          {recipe.favorite && <span className="card__fav"><Icon name="heart" size={14} fill="currentColor" stroke={0} /></span>}
          <div className="card__cap">
            <p className="card__title">{importing ? 'New recipe' : failed ? 'Couldn’t read this one' : recipe.title}</p>
            <p className="card__meta">{importing ? STAGE[recipe.importStage || 'reading'] || 'Writing the steps' : failed ? 'Tap to try again' : meta || `${recipe.ingredients.length} ingredients`}</p>
          </div>
        </div>
      </Link>
    </motion.div>
  );
});

/** Le foto degli step, una alla volta: ogni due secondi e mezzo la successiva si dissolve sopra. Ferma quando è fuori schermo. */
function StepReel({ photos }: { photos: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (photos.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let timer = 0;
    const io = new IntersectionObserver(([e]) => {
      window.clearInterval(timer);
      if (e.isIntersecting) timer = window.setInterval(() => setAt((i) => (i + 1) % photos.length), 2500);
    }, { threshold: 0.5 });
    if (box.current) io.observe(box.current);
    return () => { io.disconnect(); window.clearInterval(timer); };
  }, [photos.length]);
  const n = photos.length;
  // In pagina solo la foto di prima, quella di adesso e la prossima (che così è già scaricata).
  const near = [...new Set([(at + n - 1) % n, at, (at + 1) % n])];
  return (
    <div ref={box} className="wide__reel" aria-hidden="true">
      {/* Lo step di prima resta pieno sotto mentre il nuovo gli compare sopra: il passaggio non scende mai al nero. */}
      {near.map((i) => <img key={i} src={photos[i]} alt="" className={i === at ? 'is-on' : i === (at + n - 1) % n ? 'is-before' : ''} />)}
      <span className="wide__step">Step {at + 1} of {n}</span>
    </div>
  );
}

/** La scheda larga in cima al ricettario: a sinistra la copertina, a destra gli step che passano uno dopo l'altro. */
export function WideCard({ recipe }: { recipe: Recipe }) {
  const importing = recipe.status === 'importing';
  const failed = recipe.status === 'failed';
  const photos = importing ? [] : [...(recipe.stepFrames || [])].sort((a, b) => a.step - b.step).map((f) => f.frames[0]?.url).filter((u): u is string => !!u);
  const split = photos.length >= 2 && !!recipe.imageUrl;
  const facts = [minutes(recipe.cookMinutes), recipe.ingredients.length ? `${recipe.ingredients.length} ingredients` : null, recipe.servings ? `serves ${recipe.servings}` : null].filter(Boolean).join(' · ');
  return (
    <Link href={`/r/${recipe.id}`} state={{ from: 'library' }} className={`wide ${split ? 'wide--split' : ''}`}>
      {recipe.imageUrl && !importing ? <img className="wide__img" src={recipe.imageUrl} alt="" /> : <span className="shimmer card__ph" />}
      {split && <StepReel photos={photos} />}
      {importing && <span className="card__busy"><span className="spinner" /></span>}
      {recipe.creator?.handle && !importing && <span className="wide__by">@{recipe.creator.handle}</span>}
      <div className="wide__cap">
        <p className="wide__title">{importing ? 'New recipe' : failed ? 'Couldn’t read this one' : recipe.title}</p>
        <p className="wide__meta">{importing ? STAGE[recipe.importStage || 'reading'] || 'Writing the steps' : failed ? 'Tap to try again' : facts}</p>
      </div>
    </Link>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Link, useLocation } from 'wouter';
import { Icon } from '../../components/Icon';
import { Swap } from '../../components/Swap';
import { RecipeCard, WideCard } from '../../components/RecipeCard';
import { Sheet, originOf, type Origin } from '../../components/Sheet';
import { AddRecipe } from '../../components/AddRecipe';
import { deleteCategory, saveCategory, setInCategory, useCategories, useRecipes, useSession } from '../../lib/store';
import { CategoryForm, RecipePicker } from '../../components/Categories';
import { toast } from '../../components/Toast';
import { used } from '../../lib/usage';
import { minutes } from '../../lib/kitchen';

/** Le cucine che il ricettario mostra: le stesse tra cui sceglie il modello (backend/lib/web-import.js). */
const CUISINES = ['Italian', 'Mexican', 'Japanese', 'Greek', 'Thai', 'Indian', 'American', 'Chinese', 'Middle Eastern', 'Korean', 'French'];

/** Le ricette salvate prima dell'elenco hanno cucine scritte a mano libera ("Fusion Japanese"):
 *  qui tornano sotto la cucina dell'elenco che nominano. Quelle che non ne nominano nessuna restano senza. */
function cuisineOf(r: { cuisine?: string | null }): string | null {
  const c = (r.cuisine || '').toLowerCase();
  if (!c) return null;
  return CUISINES.find((k) => c === k.toLowerCase()) || CUISINES.find((k) => c.includes(k.toLowerCase())) || null;
}

/** I filtri del ricettario. Dieta, tipo di piatto e metodo li mette il modello all'import (recipe.tags);
 *  tempo e pochi ingredienti si calcolano qui, quindi valgono anche per le ricette salvate prima. */
const TAG_GROUPS: { name: string; tags: [string, string][] }[] = [
  { name: 'Diet', tags: [['vegan', 'Vegan'], ['vegetarian', 'Vegetarian'], ['gluten-free', 'Gluten-free'], ['dairy-free', 'Dairy-free']] },
  { name: 'Meal', tags: [['breakfast', 'Breakfast'], ['main', 'Main'], ['side', 'Side'], ['dessert', 'Dessert'], ['snack', 'Snack'], ['drink', 'Drink']] },
  { name: 'Time', tags: [['u15', 'Under 15 min'], ['u30', 'Under 30 min']] },
  { name: 'Effort', tags: [['few', 'Few ingredients'], ['one-pan', 'One pan'], ['no-cook', 'No cook'], ['air-fryer', 'Air fryer']] },
];

/** Ogni tag ha il suo colore: una tinta piena e chiara da spento con la scritta nel tono scuro; da acceso si scambiano. */
const TAG_COLORS: Record<string, [string, string]> = {"vegan": ["#CDEFD6", "#1F7A3D"], "vegetarian": ["#E3F0B8", "#55750F"], "gluten-free": ["#FFE6A6", "#8A5E00"], "dairy-free": ["#CFE7FB", "#1C5E94"], "breakfast": ["#FFDDBD", "#A14A08"], "main": ["#FFD0D4", "#B81F35"], "side": ["#E4D8FB", "#5A34B0"], "dessert": ["#FBD3E6", "#A8246B"], "snack": ["#F6EBA0", "#6F5C00"], "drink": ["#C6EFEC", "#0C6E6A"], "u15": ["#C9F0DE", "#0B7550"], "u30": ["#D5DEFB", "#2F49B5"], "few": ["#EED6F5", "#7E2F99"], "one-pan": ["#EBD8C6", "#7C4318"], "no-cook": ["#CFEAF3", "#1F6E8C"], "air-fryer": ["#FFD6CC", "#A8371F"]};

function hasTag(r: { tags?: string[] | null; cookMinutes?: number; ingredients: unknown[] }, tag: string): boolean {
  if (tag === 'u15') return !!r.cookMinutes && r.cookMinutes <= 15;
  if (tag === 'u30') return !!r.cookMinutes && r.cookMinutes <= 30;
  if (tag === 'few') return r.ingredients.length > 0 && r.ingredients.length <= 6;
  return !!r.tags?.includes(tag);
}

export function Library() {
  const { user } = useSession();
  const [, navigate] = useLocation();
  const recipes = useRecipes(user?.uid);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [filtering, setFiltering] = useState(false);
  const addBtn = useRef<HTMLButtonElement>(null);
  const [from, setFrom] = useState<Origin>(null);
  const [adding, setAdding] = useState(false);
  const categories = useCategories(user?.uid);
  const [catSheet, setCatSheet] = useState<'new' | 'edit' | 'pick' | null>(null);
  const newBtn = useRef<HTMLButtonElement>(null);
  const editBtn = useRef<HTMLButtonElement>(null);
  const pickBtn = useRef<HTMLButtonElement>(null);
  const openCat = (which: 'new' | 'edit' | 'pick', el: Element | null) => { setFrom(originOf(el)); setCatSheet(which); };
  const activeCat = filter.startsWith('c:') ? categories?.find((c) => c.id === filter.slice(2)) : undefined;
  const openAdd = (el: Element | null) => { setFrom(originOf(el)); setAdding(true); };

  const filters = useMemo(() => {
    const cuisines = new Map<string, number>();
    for (const r of recipes || []) { const c = cuisineOf(r); if (c) cuisines.set(c, (cuisines.get(c) || 0) + 1); }
    // Tutte le cucine, non solo le prime: ogni fila che si vede sotto ha il suo filtro qui in alto.
    const top = [...cuisines.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => [c, c]);
    const mine = (categories || []).map((c) => [`c:${c.id}`, `${c.emoji ? c.emoji + ' ' : ''}${c.name}`]);
    const base = [['all', 'All'], ...mine];
    return [...base, ...top];
  }, [recipes, categories]);

  const shown = useMemo(() => {
    let list = recipes || [];
    if (filter === 'fav') list = list.filter((r) => r.favorite);
    else if (filter.startsWith('c:')) { const ids = new Set(activeCat?.recipeIds || []); list = list.filter((r) => ids.has(r.id)); }
    else if (filter !== 'all') list = list.filter((r) => cuisineOf(r) === filter);
    const s = q.trim().toLowerCase();
    if (s) list = list.filter((r) => r.title.toLowerCase().includes(s) || r.ingredients.some((g) => g.name.toLowerCase().includes(s)));
    for (const t of tags) list = list.filter((r) => r.status !== 'importing' && hasTag(r, t));
    return list;
  }, [recipes, filter, q, activeCat, tags]);
  // Nel pannello solo i filtri che nel ricettario trovano almeno una ricetta.
  const tagGroups = useMemo(() => TAG_GROUPS
    .map((g) => ({ ...g, tags: g.tags.filter(([id]) => (recipes || []).some((r) => r.status !== 'importing' && hasTag(r, id))) }))
    .filter((g) => g.tags.length), [recipes]);
  const toggleTag = (id: string) => setTags((now) => now.includes(id) ? now.filter((t) => t !== id) : [...now, id]);
  // Categoria cancellata mentre era aperta: si torna a tutte.
  useEffect(() => { if (filter.startsWith('c:') && categories && !activeCat) setFilter('all'); }, [filter, categories, activeCat]);
  // La categoria scelta (o appena creata) entra nella fila dei chip.
  useEffect(() => { document.querySelector('.chip-tab.is-on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }, [filter]);
  // Cambiando filtro la pagina cambia forma: si riparte dall'alto, con la testata in vista.
  useEffect(() => { window.scrollTo({ top: 0 }); }, [filter, tags.length > 0]);

  const empty = recipes && recipes.length === 0;
  // In alto l'ultima ricetta salvata, a tutta larghezza: una sola protagonista, il resto del ricettario sotto.
  // Solo sulla vista intera: con un filtro o una ricerca torna la testata normale.
  const hero = filter === 'all' && !searching && !q && !tags.length ? recipes?.find((r) => r.imageUrl && r.status !== 'importing' && r.status !== 'failed') : undefined;
  // Senza filtri il ricettario è a file, una per categoria, che scorrono di lato.
  const browse = filter === 'all' && !searching && !q && !tags.length;
  const rows = useMemo(() => {
    if (!recipes) return [];
    const chips = new Set([...filters.map(([id]) => id), 'fav']);
    const out: { id: string; label: string; list: typeof recipes; open: boolean }[] = [];
    const add = (id: string, label: string, list: typeof recipes) => { if (list.length) out.push({ id, label, list, open: chips.has(id) }); };
    const placed = new Set<string>();
    for (const c of categories || []) {
      const ids = new Set(c.recipeIds);
      const list = recipes.filter((r) => ids.has(r.id));
      list.forEach((r) => placed.add(r.id));
      add(`c:${c.id}`, `${c.emoji ? c.emoji + ' ' : ''}${c.name}`, list);
    }
    add('fav', 'Favorites', recipes.filter((r) => r.favorite));
    const cuisines = new Map<string, typeof recipes>();
    for (const r of recipes) { const c = cuisineOf(r); if (c) { cuisines.set(c, [...(cuisines.get(c) || []), r]); placed.add(r.id); } }
    for (const [c, list] of [...cuisines.entries()].sort((a, b) => b[1].length - a[1].length)) add(c, c, list);
    add('more', 'More', recipes.filter((r) => !placed.has(r.id)));
    return out;
  }, [recipes, categories, filters, hero?.id]);
  // Le ultime salvate, in schede larghe sopra le categorie: lì finiscono anche quelle ancora in arrivo.
  const latest = browse && recipes ? recipes.filter((r) => r.id !== hero?.id).slice(0, 6) : [];
  const hasFav = !!recipes?.some((r) => r.favorite);
  const heroSteps = hero ? ((hero.segments?.length || 0) >= 2 ? hero.segments!.length : hero.steps.length) : 0;
  const account = (
    <Link href="/settings" className="bar__avatar" aria-label="Account">
      {user?.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <Icon name="user" size={18} />}
    </Link>
  );

  return (
    <main className="page">
      {hero ? (
        <section className="lhero" onClick={() => navigate(`/r/${hero.id}`, { state: { from: 'library' } })}>
          <img className="lhero__img" src={hero.imageUrl!} alt="" />
          <header className="lhero__top" onClick={(e) => e.stopPropagation()}>
            <h1 className="lhero__name">Cookbook</h1>
            <span className="lhero__btn lhero__btn--me">{account}</span>
          </header>
          <div className="lhero__body">
            <p className="lhero__note">Last saved</p>
            <h2 className="lhero__title">{hero.title}</h2>
            <div className="lhero__foot">
              <button className="lhero__cook" onClick={(e) => { e.stopPropagation(); navigate(`/cook/${hero.id}`, { state: { from: 'library' } }); }}><Icon name="play" size={12} fill="currentColor" stroke={0} /> Cook</button>
              <span className="lhero__note">{[minutes(hero.cookMinutes), heroSteps ? `${heroSteps} steps` : ''].filter(Boolean).join(' · ')}</span>
            </div>
          </div>
        </section>
      ) : (
        <header className="bar">
          <h1 className="bar__title">Cookbook</h1>
          <div className="bar__actions">
            {!empty && <button className="bar__btn" onClick={() => { setSearching((s) => !s); setQ(''); }} aria-label="Search"><Swap id={searching ? 'close' : 'search'}><Icon name={searching ? 'close' : 'search'} /></Swap></button>}
            {account}
          </div>
        </header>
      )}

      <AnimatePresence initial={false}>
        {searching && (
          <motion.div className="search" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }}>
            <div className="field field--quiet"><Icon name="search" size={17} />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Recipes or ingredients" aria-label="Search recipes" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {recipes === null && (
        <div className="grid">{[0, 1, 2, 3].map((i) => <div key={i}><div className="card__img shimmer" /></div>)}</div>
      )}

      {empty && (
        <section className="empty">
          <div className="empty__art" aria-hidden="true">
            {['v-tacos', 'v-ramen', 'v-dumplings'].map((p) => <span key={p} className="plate"><img src={`/assets/food/${p}.jpg`} alt="" /></span>)}
          </div>
          <h2>Your cookbook is empty</h2>
          <p>Save a recipe video from TikTok or Instagram and it shows up here, ready to cook.</p>
          <button ref={addBtn} className="btn btn--cherry" onClick={() => openAdd(addBtn.current)}><Icon name="plus" size={18} stroke={2.6} /> Add your first recipe</button>
        </section>
      )}

      {recipes && recipes.length > 0 && (
        <>
          {latest.length > 0 && (
            <section className="shelf">
              <h2 className="shelf__name">Recently saved</h2>
              <div className="shelf__row shelf__row--wide">
                {latest.map((r) => <WideCard key={r.id} recipe={r} />)}
              </div>
            </section>
          )}
          <div className="chips" role="tablist" aria-label="Filter recipes">
            {hasFav && <button className={`chip-round ${filter === 'fav' ? 'is-on' : ''}`} onClick={() => setFilter(filter === 'fav' ? 'all' : 'fav')} aria-label="Favorites" aria-pressed={filter === 'fav'}><Icon name="heart" size={17} fill={filter === 'fav' ? 'currentColor' : 'none'} /></button>}
            {tagGroups.length > 0 && (
              <button className={`chip-round ${filtering || tags.length ? 'is-on' : ''}`} onClick={() => setFiltering((f) => !f)} aria-expanded={filtering} aria-label={tags.length ? `Filters, ${tags.length} on` : 'Filters'}>
                <Icon name="filter" size={17} stroke={2.4} />{tags.length > 0 && <b className="chip-round__n">{tags.length}</b>}
              </button>
            )}
            {/* La lente sta qui solo quando in alto c'è la foto: con la testata normale c'è già la sua. */}
            {hero && <button className="chip-round" onClick={() => { setSearching(true); window.scrollTo({ top: 0 }); }} aria-label="Search"><Icon name="search" size={17} /></button>}
            {filters.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={filter === id} className={`chip-tab ${filter === id ? 'is-on' : ''}`} onClick={() => setFilter(id)}>
                {filter === id && <motion.span layoutId="chip-on" className="chip-tab__bg" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                <span>{label}</span>
              </button>
            ))}
            <button ref={newBtn} className="chip-tab chip-tab--new" onClick={() => openCat('new', newBtn.current)} aria-label="New category">
              <Icon name="plus" size={14} stroke={2.6} /><span>New</span>
            </button>
          </div>
          {/* I tag escono sotto la fila dei filtri, dal loro pulsante: niente foglio, niente conferma. */}
          {filtering && (
            <div className="tagtray">
              {tagGroups.flatMap((g) => g.tags).map(([id, label], n) => (
                <button key={id} className={`tag ${tags.includes(id) ? 'is-on' : ''}`} style={{ '--tag-soft': TAG_COLORS[id]?.[0] || '#EAE2D5', '--tag': TAG_COLORS[id]?.[1] || '#1B1313', transitionDelay: `${Math.min(n, 8) * 35}ms, ${Math.min(n, 8) * 35}ms, 0ms, 0ms` } as React.CSSProperties} aria-pressed={tags.includes(id)} onClick={() => toggleTag(id)}>{label}</button>
              ))}
              {tags.length > 0 && <button className="tagtray__clear" onClick={() => setTags([])}>Clear</button>}
            </div>
          )}
          <AnimatePresence initial={false}>
            {activeCat && (
              <motion.div key="catbar" className="cat-bar" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
                <div className="cat-bar__in">
                  <span className="cat-bar__count">{activeCat.recipeIds.filter((id) => recipes.some((r) => r.id === id)).length} recipes</span>
                  <button ref={pickBtn} className="cat-bar__btn" onClick={() => openCat('pick', pickBtn.current)}><Icon name="plus" size={15} stroke={2.6} /> Add recipes</button>
                  <button ref={editBtn} className="cat-bar__btn" onClick={() => openCat('edit', editBtn.current)}><Icon name="pencil" size={15} /> Edit</button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          {browse ? rows.map((row) => (
            <section key={row.id} className="shelf">
              {row.open
                ? <button className="shelf__name" onClick={() => { setFilter(row.id); window.scrollTo({ top: 0 }); }}>{row.label}<Icon name="next" size={17} stroke={2.6} /></button>
                : <h2 className="shelf__name">{row.label}</h2>}
              <div className="shelf__row">
                {row.list.map((r, i) => <RecipeCard key={r.id} recipe={r} index={i} />)}
              </div>
            </section>
          )) : (
            <motion.div className="grid" layout>
              <AnimatePresence mode="popLayout">
                {shown.map((r, i) => <RecipeCard key={r.id} recipe={r} index={i} />)}
              </AnimatePresence>
            </motion.div>
          )}
          {!shown.length && (activeCat && !q && !tags.length ? (
            <div className="cat-empty">
              <span aria-hidden="true">{activeCat.emoji || '📁'}</span>
              <p>Nothing in {activeCat.name} yet.</p>
              <button className="btn btn--cherry" onClick={() => openCat('pick', pickBtn.current)}><Icon name="plus" size={16} stroke={2.6} /> Add recipes</button>
            </div>
          ) : <p className="quiet-note">No recipes match.</p>)}
        </>
      )}

      <Sheet open={catSheet === 'new'} onClose={() => setCatSheet(null)} from={from} label="New category">
        <CategoryForm onSave={async (name, emoji) => {
          const id = await saveCategory(user!.uid, { name, emoji });
          used('folder.use');
          setFilter(`c:${id}`);
          setCatSheet('pick');
        }} />
      </Sheet>
      <Sheet open={catSheet === 'edit' && !!activeCat} onClose={() => setCatSheet(null)} from={from} label="Edit category">
        {activeCat && (
          <CategoryForm key={activeCat.id} initial={activeCat}
            onSave={async (name, emoji) => { await saveCategory(user!.uid, { id: activeCat.id, name, emoji }); setCatSheet(null); toast('Category saved', 'check'); }}
            onDelete={async () => { setCatSheet(null); setFilter('all'); await deleteCategory(user!.uid, activeCat.id); toast('Category deleted', 'trash'); }} />
        )}
      </Sheet>
      <Sheet open={catSheet === 'pick' && !!activeCat} onClose={() => setCatSheet(null)} from={from} label="Choose recipes">
        {activeCat && recipes && (
          <RecipePicker category={activeCat} recipes={recipes} onDone={() => setCatSheet(null)}
            onToggle={(rid, on) => { used('folder.use'); setInCategory(user!.uid, activeCat.id, rid, on).catch((e) => toast(e.message, 'close')); }} />
        )}
      </Sheet>
      <Sheet open={adding} onClose={() => setAdding(false)} from={from} label="Add a recipe">
        <AddRecipe onDone={() => setAdding(false)} />
      </Sheet>
    </main>
  );
}

'use strict';
const CFG = window.KHOTWA_CONFIG || {};
const SUPA = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MISSING = '<div class="missing">تُضاف هذه المعلومات لاحقًا عند توفرها.</div>';
const fmtPrice = n => n == null ? 'لم يُحدّد السعر بعد'
  : Number(n).toLocaleString('en-US') + ' <small>دينار عراقي</small>';
const norm = s => String(s || '').toLowerCase()
  .replace(/[ً-ٰٟ]/g, '').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه')
  .replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/(^|\s)ابن(?=\s|$)/g, '$1بن').replace(/\s+/g, ' ').trim();

let DB = null;          // {governorates, universities, departments, courses, announcements, settings}
let adminAuthed = sessionStorage.getItem('khotwa-admin') === '1';
let supaToken = sessionStorage.getItem('khotwa-supa-token') || '';

function seedToDB(seed) {
  const courses = [];
  const departments = seed.departments.map((d, i) => {
    const id = 'dep-' + (d.code || i + 1);
    (d.courses || []).forEach((c, j) => courses.push({
      id: id + '-c' + (j + 1), name: c.name, price_iqd: c.price_iqd,
      description: c.description || '', instructor: c.instructor || '', image_url: c.image_url || '',
      registration_open: true, visible: true, sort: courses.length,
      department_id: id, department: d.department, university: d.university, college: d.college || ''
    }));
    return { id, code: d.code || '', university: d.university, college: d.college || '',
      department: d.department, degree: d.degree || '', backgrounds: d.backgrounds || [],
      subjects: d.subjects || [], sources: d.sources || [],
      seats_general: d.seats_general, seats_private: d.seats_private,
      seats_note: d.seats_note || '', notes: d.notes || '', status: d.status || '', image_url: d.image_url || '', attachments: d.attachments || [],
      visible: true, sort: i, updated_at: '' };
  });
  return {
    governorates: seed.governorates.map((g, i) =>
      ({ id: 'gov-' + (i + 1), name: g, image_url: (seed.governorate_images || {})[g] || '', visible: true, sort: i })),
    universities: seed.universities.map((u, i) =>
      ({ id: 'uni-' + (i + 1), name: u.name, governorate: u.governorate,
         city: u.city || '', image_url: u.image_url || '', visible: true, sort: i })),
    departments, courses,
    announcements: [],
    settings: { hero_title: 'مستقبلك الأكاديمي يبدأ بخطوة',
      hero_text: 'دليلك الموثوق للدراسات العليا والامتحان التنافسي في الجامعات العراقية: المحافظات، الجامعات، الأقسام، الخلفيات العلمية، مواد الامتحان، والكورسات.',
      logo_url: '', student_guide: '', updated_at: '' }
  };
}

async function supaFetch(path, opts = {}) {
  const res = await fetch(CFG.supabaseUrl + path, {
    ...opts,
    headers: { apikey: CFG.supabaseAnonKey,
      Authorization: 'Bearer ' + (supaToken || CFG.supabaseAnonKey),
      'Content-Type': 'application/json', ...(opts.headers || {}) }
  });
  if (!res.ok) throw new Error('Supabase ' + res.status + ': ' + (await res.text()).slice(0, 200));
  return res.status === 204 ? null : res.json();
}

async function loadDB() {
  // بيانات الدليل المنشورة (data-seed.json) هي المعتمدة للجامعات والأقسام والكورسات والأسعار،
  // حتى لا تطغى نسخة قديمة في قاعدة البيانات على التحديثات المنشورة.
  const seed = await (await fetch('data-seed.json')).json();
  DB = seedToDB(seed);
  if (SUPA) {
    try {
      const [ann, set] = await Promise.all([
        supaFetch('/rest/v1/announcements?select=*&order=created_at.desc'),
        supaFetch('/rest/v1/settings?select=*&limit=1')
      ]);
      if (ann.length) DB.announcements = ann;
      if (set[0]) DB.settings = { ...DB.settings, ...set[0] };
    } catch (e) { console.warn('Supabase announcements/settings load failed', e); }
  }
}
async function saveDB() {
  DB.settings.updated_at = new Date().toISOString();
  if (SUPA && supaToken) {
    for (const table of ['governorates','universities','departments','courses','announcements']) {
      await supaFetch('/rest/v1/' + table, { method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify(DB[table].map(({ attachments, ...row }) => row)) });
    }
    await supaFetch('/rest/v1/settings', { method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify([{ id: 1, ...DB.settings }]) });
  } else {
    localStorage.setItem('khotwa-data-v3', JSON.stringify(DB));
  }
  applySettings();
}

function applySettings() {
  if (DB?.settings?.logo_url) $('#logoImg').src = DB.settings.logo_url;
}
const vis = a => a.filter(x => x.visible !== false)
  .sort((x, y) => (x.sort ?? 0) - (y.sort ?? 0));
const collegesOf = uni => [...new Set(vis(DB.departments)
  .filter(d => d.university === uni).map(d => d.college || 'لم تُحدّد الكلية بعد'))];
const depsOf = (uni, col) => vis(DB.departments)
  .filter(d => d.university === uni && (d.college || 'لم تُحدّد الكلية بعد') === col);


const SPECIALTIES = ['الأحياء المجهرية', 'التحليلات المرضية', 'الكيمياء الحياتية', 'علوم الحياة', 'الهندسة الوراثية والتقنيات الأحيائية'];
function specialtyOf(d) {
  const t = norm([d.department, d.college].join(' '));
  if (/كيمياء/.test(t)) return 'الكيمياء الحياتية';
  if (/تحليلات|مختبرات/.test(t)) return 'التحليلات المرضية';
  if (/احياء (ال)?مجهريه|ميكروب/.test(t)) return 'الأحياء المجهرية';
  if (/هندسه|وراثيه|تقانات|تقنيات احيائيه/.test(t)) return 'الهندسة الوراثية والتقنيات الأحيائية';
  if (/علوم (ال)?حياه/.test(t)) return 'علوم الحياة';
  return 'تخصصات أخرى';
}
const SPEC_ICON = { 'الأحياء المجهرية': '🦠', 'التحليلات المرضية': '🧪', 'الكيمياء الحياتية': '⚗️',
  'علوم الحياة': '🌿', 'الهندسة الوراثية والتقنيات الأحيائية': '🧬', 'تخصصات أخرى': '🎓' };
function coverHTML(imageUrl, title, icon, cls = '') {
  if (imageUrl) return `<img class="cover ${cls}" src="${esc(imageUrl)}" alt="${esc(title)}" loading="lazy">`;
  return `<div class="cover-art ${cls}" aria-hidden="true"><span>${icon || '🏛️'}</span></div>`;
}
function uniCard(u) {
  const deps = vis(DB.departments).filter(d => d.university === u.name);
  const specs = [...new Set(deps.map(specialtyOf))].slice(0, 3);
  return `<button class="card" data-go="uni/${encodeURIComponent(u.name)}">
    ${coverHTML(u.image_url, u.name, '🏛️')}
    <h3>${esc(u.name)}</h3>
    <p>📍 ${esc(u.governorate)}${u.city ? ' — ' + esc(u.city) : ''}</p>
    <p>${deps.length} قسم / تخصص</p>
    <div class="tags">${specs.map(x => `<span class="badge">${SPEC_ICON[x] || ''} ${esc(x)}</span>`).join('')}</div>
  </button>`;
}
function groupedCourses(list) {
  const map = new Map();
  for (const c of list) {
    const key = norm([c.name, c.description, c.price_iqd].join('|'));
    if (!map.has(key)) map.set(key, { ...c, covers: [] });
    const g = map.get(key);
    const label = [c.university, c.department].filter(Boolean).join(' — ');
    if (label && !g.covers.some(x => x.label === label))
      g.covers.push({ label, university: c.university, department: c.department, college: c.college || '' });
  }
  return [...map.values()];
}

/* ---------- Views ---------- */
function homeView() {
  const s = DB.settings;
  return `
  <section class="hero">
    <h1>${esc(s.hero_title).replace('بخطوة', '<em>بخطوة</em>')}</h1>
    <p>${esc(s.hero_text)}</p>
    <form class="searchbar" id="heroSearch">
      <input name="q" placeholder="ابحث عن جامعة أو قسم أو تخصص…" aria-label="بحث">
      <button class="btn" type="submit">بحث</button>
    </form>
    <div class="chips" aria-label="بحث سريع حسب التخصص">
      ${SPECIALTIES.map(x => `<button type="button" class="chip" data-chip="${esc(x)}">${SPEC_ICON[x]} ${esc(x)}</button>`).join('')}
    </div>
    <p class="hero-hint">أو اختر محافظتك بالأسفل، ثم الجامعة، ثم القسم — خطوة بخطوة.</p>
  </section>
  <div class="stats">
    <div class="stat"><b>${vis(DB.governorates).length}</b><span>محافظة</span></div>
    <div class="stat"><b>${vis(DB.universities).length}</b><span>جامعة ومعهد</span></div>
    <div class="stat"><b>${vis(DB.departments).length}</b><span>قسم وتخصص</span></div>
    <div class="stat"><b>${vis(DB.courses).length}</b><span>كورس تعليمي</span></div>
  </div>
  <h2 class="sec">تصفح حسب <i>المحافظة</i></h2>
  <div class="grid">${vis(DB.governorates).map(g => `
    <button class="card" data-go="gov/${encodeURIComponent(g.name)}">
      ${coverHTML(g.image_url, g.name, '📍', 'contain')}
      <h3>📍 ${esc(g.name)}</h3>
      <p>${vis(DB.universities).filter(u => u.governorate === g.name).length} جامعة / معهد</p>
    </button>`).join('')}</div>
  ${vis(DB.announcements).length ? `<h2 class="sec">آخر <i>التحديثات</i></h2>
  <div class="grid">${vis(DB.announcements).slice(0, 3).map(annCard).join('')}</div>` : ''}
  <h2 class="sec">كورسات <i>مميزة</i></h2>
  <div class="grid">${groupedCourses(vis(DB.courses)).slice(0, 6).map(courseCard).join('')}</div>` + reviewsHTML();
}
const annCard = a => `<article class="card">
  ${a.image_url ? `<img class="cover" src="${esc(a.image_url)}" alt="">` : ''}
  <h3>${esc(a.title)}</h3><p>${esc(a.body || '')}</p>
  <p>${a.created_at ? new Date(a.created_at).toLocaleDateString('ar-IQ') : ''}</p></article>`;
const TG_USER = 'khotwa_26';
function registerMessage(c, target = {}) {
  const university = target.university || c.university || '';
  const college = target.college || c.college || '';
  const department = target.department || c.department || '';
  const price = c.price_iqd == null ? 'لم يُحدّد بعد'
    : Number(c.price_iqd).toLocaleString('en-US') + ' دينار عراقي';
  return [
    'السلام عليكم، أرغب بالاستفسار والتسجيل في كورس منصة خطوة:',
    university ? `الجامعة: ${university}` : '',
    college ? `الكلية: ${college}` : '',
    department ? `القسم / التخصص: ${department}` : '',
    `الكورس: ${c.name}`,
    c.description ? `محتويات الكورس: ${c.description}` : '',
    `السعر: ${price}`,
    'أرجو تزويدي بتفاصيل التسجيل وطريقة الدفع.'
  ].filter(Boolean).join('\n');
}
const registerLink = (c, target) =>
  `https://t.me/${TG_USER}?text=${encodeURIComponent(registerMessage(c, target))}`;
const courseCard = c => `<article class="card">
  ${c.image_url ? coverHTML(c.image_url, c.name, '🎓') : ''}
  <h3>${esc(c.name)}</h3>
  ${c.covers?.length > 1
    ? `<p>يناسب ${c.covers.length} قسم في جامعات مختلفة</p>`
    : `<p>${esc(c.university || '')} ${c.department ? '— ' + esc(c.department) : ''}</p>`}
  ${c.instructor ? `<p>المحاضر: ${esc(c.instructor)}</p>` : ''}
  <p>${esc(c.description || '')}</p>
  <div class="price">${fmtPrice(c.price_iqd)}</div>
  <span class="badge ${c.registration_open ? 'teal' : 'gold'}">${c.registration_open ? 'التسجيل مفتوح' : 'التسجيل مغلق حالياً'}</span>
  ${c.covers?.length > 1
    ? `<details class="covers reg-choose"><summary>📩 الاستفسار والتسجيل — اختر جامعتك وقسمك</summary>
       <p class="guide-hint">اضغط جامعتك وقسمك، وتنفتح رسالة تسجيل جاهزة بهذا الكورس في تيليگرام.</p>
       <ul class="clean">${c.covers.map(x => `<li><a href="${esc(registerLink(c, x))}" target="_blank" rel="noopener">${esc(x.label)}</a></li>`).join('')}</ul></details>`
    : `<p style="margin-top:12px"><a class="btn small" href="${esc(registerLink(c))}" target="_blank" rel="noopener">📩 الاستفسار والتسجيل بالكورس</a></p>`}
</article>`;

function crumbs(items) {
  return `<div class="crumbs">${items.map((it, i) =>
    (i ? '<span>←</span>' : '') +
    (it.go ? `<button data-go="${it.go}">${esc(it.label)}</button>` : `<span>${esc(it.label)}</span>`)
  ).join('')}</div>`;
}
function guideView() {
  const backgrounds = ['علوم حياة', 'تحليلات مرضية', 'طب وجراحة عامة', 'طب الأسنان', 'صيدلة',
    'طب بيطري', 'كيمياء', 'تقنيات المختبرات الطبية', 'تقنيات أحيائية'];
  return crumbs([{ label: 'الرئيسية', go: 'home' }, { label: 'دليل الجامعات' }]) +
  `<h2 class="sec">دليل <i>الجامعات العراقية</i></h2>
   <p class="guide-hint">ابحث بالاسم، أو صفّي حسب المحافظة والتخصص وشهادتك حتى تطلع لك بس الأقسام المناسبة إلك.</p>
   <div class="filters guide-filters">
     <input id="q" placeholder="ابحث عن جامعة أو قسم أو مادة…" aria-label="بحث">
     <select id="govFilter" aria-label="المحافظة"><option value="">كل المحافظات</option>
       ${vis(DB.governorates).map(g => `<option>${esc(g.name)}</option>`).join('')}</select>
     <select id="specFilter" aria-label="التخصص"><option value="">كل التخصصات</option>
       ${[...SPECIALTIES, 'تخصصات أخرى'].map(x => `<option>${esc(x)}</option>`).join('')}</select>
     <select id="bgFilter" aria-label="شهادتك"><option value="">شنو شهادتك؟ (اختياري)</option>
       ${backgrounds.map(x => `<option>${esc(x)}</option>`).join('')}</select>
   </div>
   <div id="results"></div>`;
}
function searchResults(q, gov, spec = '', bg = '') {
  const nq = norm(q), nbg = norm(bg);
  const uniGov = name => DB.universities.find(u => u.name === name)?.governorate;
  const deps = vis(DB.departments).filter(d =>
    (!gov || uniGov(d.university) === gov) &&
    (!spec || specialtyOf(d) === spec) &&
    (!nbg || norm((d.backgrounds || []).join(' ')).includes(nbg)) &&
    (!nq || nq.split(' ').every(w => norm([d.department, d.college, d.university, specialtyOf(d),
      ...(d.subjects || [])].join(' ')).includes(w))));
  const depUnis = new Set(deps.map(d => d.university));
  const unis = vis(DB.universities).filter(u =>
    (!gov || u.governorate === gov) &&
    ((spec || bg) ? depUnis.has(u.name)
      : (!nq || nq.split(' ').every(w => norm(u.name + ' ' + u.governorate + ' ' + (u.city || '')).includes(w)) || depUnis.has(u.name))));
  const filtering = !!(nq || gov || spec || bg);
  if (filtering && !unis.length && !deps.length)
    return `<div class="missing">ما لقينا نتيجة مطابقة. جرّب كلمة أقصر، أو شيل أحد الفلاتر.</div>`;
  return `<p class="result-summary">${filtering
      ? `وجدنا <b>${unis.length}</b> جامعة و<b>${deps.length}</b> قسم مطابق`
      : `اختر جامعة للبدء — <b>${unis.length}</b> جامعة ومعهد`}</p>
  <h2 class="sec">الجامعات <i>(${unis.length})</i></h2>
  <div class="grid">${unis.map(uniCard).join('') || MISSING}</div>
  ${filtering ? `<h2 class="sec">الأقسام المطابقة <i>(${deps.length})</i></h2>
  <div class="grid">${deps.map(depCard).join('') || MISSING}</div>` : ''}`;
}
const depCard = d => {
  const courses = vis(DB.courses).filter(c => c.department_id === d.id && c.price_iqd != null);
  const from = courses.length ? Math.min(...courses.map(c => c.price_iqd)) : null;
  return `<button class="card" data-go="dep/${encodeURIComponent(d.id)}">
    ${coverHTML(d.image_url, d.department, SPEC_ICON[specialtyOf(d)])}
    <span class="badge teal">${SPEC_ICON[specialtyOf(d)]} ${esc(specialtyOf(d))}</span>
    <h3>${esc(d.department)}</h3>
    <p>${esc(d.university)}${d.college ? ' — ' + esc(d.college) : ''}</p>
    ${(d.subjects || []).length ? `<div class="tags">${d.subjects.slice(0, 3).map(x => `<span class="badge">${esc(x)}</span>`).join('')}${d.subjects.length > 3 ? `<span class="badge gold">+${d.subjects.length - 3} مواد</span>` : ''}</div>` : ''}
    ${from != null ? `<p class="from-price">الكورسات تبدأ من <b>${fmtPrice(from)}</b></p>` : ''}
    ${(d.attachments || []).length ? `<span class="badge gold">📎 صور ومرفقات الجامعة (${d.attachments.length})</span>` : ''}
    ${d.status && d.status !== 'معتمدة' ? `<span class="badge gold">${esc(d.status)}</span>` : ''}
  </button>`;
};

function govView(name) {
  const gov = DB.governorates.find(g => g.name === name);
  const unis = vis(DB.universities).filter(u => u.governorate === name);
  const deps = vis(DB.departments).filter(d => unis.some(u => u.name === d.university));
  return crumbs([{ label: 'الرئيسية', go: 'home' }, { label: 'الدليل', go: 'guide' }, { label: name }]) +
  `<section class="uni-hero gov-hero">${coverHTML(gov?.image_url, name, '📍', 'hero-cover contain')}
    <div><h2>محافظة ${esc(name)}</h2>
    <p>${unis.length} جامعة / معهد · ${deps.length} قسم وتخصص</p>
    <p class="guide-hint">اختر جامعتك أو معهدك، وتظهر لك كل التفاصيل مرتبة في صفحة واحدة: الخلفيات، مواد التنافسي، المصادر، المقاعد، الكورسات والأسعار.</p></div>
  </section>
  <div class="uni-options">${unis.map(u => {
    const udeps = deps.filter(d => d.university === u.name);
    return `<button type="button" class="uni-option" data-go="uni/${encodeURIComponent(u.name)}">
      <span class="uni-option-icon">🏛️</span>
      <span class="uni-option-text"><b>${esc(u.name)}</b>
      <small>${udeps.map(d => esc(d.department)).join(' · ') || 'تُضاف الأقسام لاحقًا'}</small></span>
      <span class="uni-option-arrow">‹</span></button>`;
  }).join('') || MISSING}</div>` + motivationHTML();
}

function reviewsHTML() {
  const imgs = [1,2,3,4,5,6,7,8].map(n =>
    `<a class="review-card" href="images/reviews/review-${n}.jpg" target="_blank" rel="noopener">
       <img src="images/reviews/review-${n}.jpg" alt="رأي طالب من طلاب منصة خطوة" loading="lazy">
     </a>`).join('');
  return `<h2 class="sec">آراء <i>طلابنا</i> 💬</h2>
  <p class="guide-hint">رسائل حقيقية من طلابنا بعد الشرح والاختبارات. اسحب لليمين واليسار، واضغط أي صورة لتكبيرها.</p>
  <div class="reviews">${imgs}</div>` + motivationHTML();
}
function motivationHTML() {
  return `<section class="panel motivate">
    <h2>ليش تسجّل ويا خطوة؟ 🎓</h2>
    <ul class="clean">
      <li>شرح مرتب على مواد الامتحان التنافسي لقسمك بالضبط، بدون تشتيت.</li>
      <li>تعرف الخلفيات المقبولة والمواد والمصادر قبل ما تبدي، وتختار الكورس المناسب إلك.</li>
      <li>تسجيل سريع عبر تيليگرام برسالة جاهزة باسم جامعتك وقسمك وكورسك.</li>
    </ul>
    <a class="btn" target="_blank" rel="noopener" href="https://t.me/khotwa_26">📩 ابدأ التسجيل عبر تيليگرام</a>
  </section>`;
}
function uniView(name) {
  const u = DB.universities.find(x => x.name === name);
  if (!u) return MISSING;
  const deps = vis(DB.departments).filter(d => d.university === name);
  return crumbs([{ label: 'الرئيسية', go: 'home' }, { label: u.governorate, go: 'gov/' + encodeURIComponent(u.governorate) }, { label: name }]) +
  `<section class="uni-hero">${coverHTML(u.image_url, name, '🏛️', 'hero-cover')}
    <div><h2>${esc(name)}</h2>
    <p>📍 ${esc(u.governorate)}${u.city ? ' — ' + esc(u.city) : ''} · ${deps.length} قسم / تخصص</p>
    <p class="guide-hint">اختر القسم اللي تريده، وتظهر لك تفاصيله وكورساته مرتبة في صفحة واحدة.</p></div>
  </section>
  <div class="uni-options">${deps.map(d => `<button type="button" class="uni-option" data-go="dep/${encodeURIComponent(d.id)}">
      <span class="uni-option-icon">🎓</span>
      <span class="uni-option-text"><b>${esc(d.department)}</b>
      <small>${esc(d.college || '')}${d.degree ? ' · ' + esc(d.degree) : ''}${(d.courses || []).length ? ' · ' + d.courses.length + ' كورس' : ''}</small></span>
      <span class="uni-option-arrow">‹</span></button>`).join('') || MISSING}</div>` + motivationHTML();
}
function listOrMissing(arr) {
  return arr?.length ? `<ul class="clean">${arr.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : MISSING;
}
function depSection(d) {
  const courses = vis(DB.courses).filter(c => c.department_id === d.id);
  const seats = (d.seats_general != null || d.seats_private != null)
    ? `<p>المقاعد العامة: <b>${d.seats_general ?? 'لم تُحدّد'}</b> — المقاعد الخاصة: <b>${d.seats_private ?? 'لم تُحدّد'}</b></p>${d.seats_note ? `<p>${esc(d.seats_note)}</p>` : ''}`
    : MISSING;
  const acc = (title, body) =>
    `<details class="acc" open><summary>${title}</summary><div>${body}</div></details>`;
  return `<section class="panel" id="${esc(d.id)}">
    <span class="badge teal">${SPEC_ICON[specialtyOf(d)]} ${esc(specialtyOf(d))}</span>
    <h2>${esc(d.department)}</h2>
    <p>${esc(d.university)} — ${esc(d.college || 'لم تُحدّد الكلية بعد')}</p>
    ${d.degree ? `<span class="badge">نوع الدراسة: ${esc(d.degree)}</span>` : ''}
    ${acc('الخلفيات العلمية المقبولة', listOrMissing(d.backgrounds))}
    ${acc('مواد الامتحان التنافسي', listOrMissing(d.subjects))}
    ${(d.sources || []).length ? acc('المصادر والمراجع', listOrMissing(d.sources)) : ''}
    ${(d.seats_general != null || d.seats_private != null) ? acc('المقاعد', seats) : ''}
    ${(d.attachments || []).length ? acc('صور ومرفقات الجامعة — مواد التنافسي والخلفيات',
      `<div class="gallery">${d.attachments.map(a => `
        <figure><a href="${esc(a.image_url)}" target="_blank" rel="noopener">
          <img src="${esc(a.image_url)}" alt="${esc(a.title || d.department)}" loading="lazy"></a>
          <figcaption>${esc(a.title || '')}<span>اضغط الصورة لتكبيرها</span></figcaption></figure>`).join('')}</div>`) : ''}
    ${d.notes ? acc('ملاحظات', `<p>${esc(d.notes)}</p>`) : ''}
    <h4>الكورسات المناسبة لهذا القسم</h4>
    <div class="grid">${courses.map(courseCard).join('') ||
      '<div class="missing">لا يوجد كورس لهذا القسم حاليًا. للاستفسار، تواصل مع المنصة عبر تيليگرام.</div>'}</div>
  </section>`;
}
function depView(id) {
  const d = DB.departments.find(x => x.id === id);
  if (!d) return MISSING;
  return crumbs([{ label: 'الرئيسية', go: 'home' },
    { label: d.university, go: 'uni/' + encodeURIComponent(d.university) },
    { label: d.department }]) + depSection(d) + motivationHTML();
}
function coursesView() {
  return crumbs([{ label: 'الرئيسية', go: 'home' }, { label: 'الكورسات' }]) +
  `<h2 class="sec">الكورسات <i>التعليمية</i></h2>
   <p class="guide-hint">الكورسات المتشابهة مجمّعة ببطاقة وحدة، ومكتوب جواها لأي جامعات وأقسام تناسب.</p>
   <div class="filters"><input id="cq" placeholder="ابحث عن كورس أو مادة أو تخصص…" style="flex:1">
   <select id="cuni" aria-label="الجامعة"><option value="">كل الجامعات</option>
     ${vis(DB.universities).map(u => `<option>${esc(u.name)}</option>`).join('')}</select>
   <select id="copen"><option value="">كل الحالات</option><option value="1">التسجيل مفتوح</option><option value="0">التسجيل مغلق</option></select></div>
   <div class="grid" id="courseGrid"></div>`;
}
function updatesView() {
  return crumbs([{ label: 'الرئيسية', go: 'home' }, { label: 'آخر التحديثات' }]) +
  `<h2 class="sec">آخر <i>التحديثات</i></h2>
   <div class="grid">${vis(DB.announcements).map(annCard).join('') ||
     '<div class="missing">لا توجد تحديثات منشورة بعد — تابع قناة تيليگرام ليصلك كل جديد.</div>'}</div>
   <p style="margin-top:18px"><a class="btn" href="https://t.me/Khotwa_2026_E" target="_blank" rel="noopener">قناة تيليگرام</a></p>`;
}
function studentView() {
  return crumbs([{ label: 'الرئيسية', go: 'home' }, { label: 'دليل الطالب' }]) +
  `<section class="panel"><h2>دليل الطالب</h2>
   ${DB.settings.student_guide ? `<p>${esc(DB.settings.student_guide).replace(/\n/g, '<br>')}</p>` : `
   <ul class="clean">
     <li>اختر المحافظة ثم الجامعة ثم الكلية ثم القسم من دليل الجامعات.</li>
     <li>تحقق من الخلفيات العلمية المقبولة قبل التقديم.</li>
     <li>راجع مواد الامتحان التنافسي والمصادر المعتمدة إن توفرت.</li>
     <li>تابع المقاعد العامة والخاصة وتاريخ آخر تحديث لكل قسم.</li>
     <li>اختر الكورس المناسب وتواصل مع المنصة عبر تيليگرام للتسجيل.</li>
   </ul>`}</section>`;
}
function sourcesView() {
  const withSrc = vis(DB.departments).filter(d => d.sources?.length);
  return crumbs([{ label: 'الرئيسية', go: 'home' }, { label: 'المصادر والمراجع' }]) +
  `<h2 class="sec">المصادر <i>والمراجع</i></h2>` +
  (withSrc.length ? withSrc.map(d => `<section class="panel">
      <h2 style="font-size:20px">${esc(d.department)} — ${esc(d.university)}</h2>
      ${listOrMissing(d.sources)}</section>`).join('')
    : MISSING);
}
function contactView() {
  return crumbs([{ label: 'الرئيسية', go: 'home' }, { label: 'التواصل' }]) +
  `<section class="panel" style="text-align:center"><h2>تواصل مع منصة خطوة</h2>
   <p>للاستفسار والتسجيل في الكورسات:</p>
   <p style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-top:18px">
     <a class="btn teal" href="https://t.me/khotwa_26" target="_blank" rel="noopener">تيليگرام @khotwa_26</a>
     <a class="btn" href="https://t.me/Khotwa_2026_E" target="_blank" rel="noopener">قناة تيليگرام</a>
     <a class="btn ghost" href="https://instagram.com/khotwa_edu_2026" target="_blank" rel="noopener">إنستغرام @khotwa_edu_2026</a>
   </p></section>`;
}

/* ---------- Admin ---------- */
const ENTITIES = {
  governorates: { label: 'المحافظات', fields: [['name','الاسم'],['image_url','صورة (رابط أو رفع)','image'],['sort','الترتيب','number'],['visible','ظاهر','check']] },
  universities: { label: 'الجامعات', fields: [['name','الاسم'],['governorate','المحافظة'],['city','المدينة'],['image_url','صورة','image'],['sort','الترتيب','number'],['visible','ظاهر','check']] },
  departments: { label: 'الأقسام', fields: [['department','اسم القسم'],['university','الجامعة'],['college','الكلية'],['degree','نوع الدراسة'],['backgrounds','الخلفيات العلمية (سطر لكل واحدة)','lines'],['subjects','مواد الامتحان (سطر لكل مادة)','lines'],['sources','المصادر (سطر لكل مصدر)','lines'],['seats_general','المقاعد العامة','number'],['seats_private','المقاعد الخاصة','number'],['seats_note','ملاحظة المقاعد'],['notes','ملاحظات','area'],['status','حالة المعلومات'],['image_url','صورة القسم','image'],['sort','الترتيب','number'],['visible','ظاهر','check']] },
  courses: { label: 'الكورسات', fields: [['name','اسم الكورس'],['university','الجامعة'],['department','القسم'],['instructor','المحاضر'],['description','الوصف والمحتويات','area'],['price_iqd','السعر (دينار)','number'],['image_url','صورة الكورس','image'],['registration_open','التسجيل مفتوح','check'],['sort','الترتيب','number'],['visible','ظاهر','check']] },
  announcements: { label: 'الإعلانات', fields: [['title','العنوان'],['body','النص','area'],['image_url','صورة','image'],['visible','ظاهر','check']] }
};
let adminTab = 'courses', editing = null;

function adminView() {
  if (!adminAuthed) return `<section class="panel" style="max-width:460px;margin:40px auto">
    <h2>لوحة الإدارة</h2>
    ${SUPA ? '<p>سجّل الدخول بحساب المدير في Supabase.</p>' :
      '<div class="notice">وضع التجربة المحلي: الحفظ على هذا الجهاز فقط. للربط الحقيقي املأ config.js ببيانات Supabase (انظر README). كلمة المرور الافتراضية: khotwa-admin — غيّرها من تبويب الإعدادات.</div>'}
    <form class="admin" id="loginForm">
      ${SUPA ? '<label>البريد الإلكتروني<input name="email" type="email" required></label>' : ''}
      <label>كلمة المرور<input name="password" type="password" required></label>
      <button class="btn" type="submit">دخول</button>
      <div id="loginErr"></div>
    </form></section>`;
  const tabs = [...Object.entries(ENTITIES).map(([k, v]) => [k, v.label]),
    ['settings', 'الإعدادات والنصوص'], ['backup', 'النسخ الاحتياطي']];
  return `<h2 class="sec">لوحة <i>الإدارة</i></h2>
  ${SUPA ? '' : '<div class="notice">وضع محلي للتجربة — التعديلات تُحفظ على هذا الجهاز فقط حتى يتم ربط Supabase.</div>'}
  <div class="tabs">${tabs.map(([k, l]) =>
    `<button data-tab="${k}" class="${adminTab === k ? 'on' : ''}">${l}</button>`).join('')}
    <button id="logoutBtn">تسجيل الخروج</button></div>
  <div id="adminBody">${adminBody()}</div>`;
}
function adminBody() {
  if (adminTab === 'settings') {
    const s = DB.settings;
    return `<form class="admin panel" id="settingsForm">
      <label>العنوان الرئيسي<input name="hero_title" value="${esc(s.hero_title)}"></label>
      <label>النص التعريفي<textarea name="hero_text">${esc(s.hero_text)}</textarea></label>
      <label>دليل الطالب (اتركه فارغاً للنص الافتراضي)<textarea name="student_guide">${esc(s.student_guide || '')}</textarea></label>
      <label>شعار المنصة<input name="logo_url" value="${esc(s.logo_url || '')}" placeholder="رابط الصورة">
      <input type="file" accept="image/jpeg,image/png,image/webp" data-upload="logo_url"></label>
      ${s.logo_url ? `<img class="preview" src="${esc(s.logo_url)}" alt="">` : ''}
      ${SUPA ? '' : '<label>كلمة مرور الإدارة المحلية<input name="admin_pass" type="text" placeholder="اتركها فارغة للإبقاء على الحالية"></label>'}
      <button class="btn" type="submit">حفظ الإعدادات</button></form>`;
  }
  if (adminTab === 'backup') return `<section class="panel"><h2>النسخ الاحتياطي</h2>
    <p>نزّل نسخة كاملة من البيانات، أو استعد نسخة سابقة.</p>
    <p style="display:flex;gap:12px;flex-wrap:wrap;margin-top:14px">
      <button class="btn" id="exportBtn">تنزيل نسخة احتياطية JSON</button>
      <label class="btn ghost">استعادة نسخة<input type="file" accept="application/json" id="importFile" hidden></label>
    </p><div id="backupMsg"></div></section>`;
  const ent = ENTITIES[adminTab], rows = DB[adminTab];
  const title = r => r.name || r.department || r.title || r.id;
  return `<div class="filters"><input id="adminQ" placeholder="بحث…" style="flex:1">
    <button class="btn" id="addBtn">+ إضافة</button></div>
    <div style="overflow-x:auto"><table class="admin"><thead><tr>
      <th>الاسم</th><th>ظاهر</th><th>إجراءات</th></tr></thead>
      <tbody id="adminRows">${rows.map(r => `<tr data-search="${esc(norm(title(r)))}">
        <td>${esc(title(r))}</td><td>${r.visible === false ? 'مخفي' : 'ظاهر'}</td>
        <td><button class="btn small ghost" data-edit="${esc(r.id)}">تعديل</button>
        <button class="btn small danger" data-del="${esc(r.id)}">حذف</button></td></tr>`).join('')}
      </tbody></table></div>
    <div id="editArea">${editing ? editForm(ent, editing) : ''}</div>`;
}
function editForm(ent, rec) {
  return `<form class="admin panel" id="editForm"><h2>${rec.id ? 'تعديل' : 'إضافة'} — ${ent.label}</h2>
  ${ent.fields.map(([key, label, type]) => {
    const v = rec[key];
    if (type === 'check') return `<label><span><input type="checkbox" name="${key}" ${v !== false ? 'checked' : ''} style="width:auto"> ${label}</span></label>`;
    if (type === 'lines') return `<label>${label}<textarea name="${key}">${esc((v || []).join('\n'))}</textarea></label>`;
    if (type === 'area') return `<label>${label}<textarea name="${key}">${esc(v || '')}</textarea></label>`;
    if (type === 'image') return `<label>${label}<input name="${key}" value="${esc(v || '')}" placeholder="رابط الصورة">
      <input type="file" accept="image/jpeg,image/png,image/webp" data-upload="${key}">
      ${v ? `<img class="preview" src="${esc(v)}" alt="">` : ''}</label>`;
    return `<label>${label}<input name="${key}" type="${type === 'number' ? 'number' : 'text'}" value="${esc(v ?? '')}"></label>`;
  }).join('')}
  <div style="display:flex;gap:10px"><button class="btn" type="submit">حفظ</button>
  <button class="btn ghost" type="button" id="cancelEdit">إلغاء</button></div>
  <div id="editMsg"></div></form>`;
}
async function compressImage(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/webp', 0.82));
}
async function uploadImage(file) {
  const blob = await compressImage(file);
  if (SUPA && supaToken) {
    const path = Date.now() + '-' + Math.random().toString(36).slice(2) + '.webp';
    const res = await fetch(`${CFG.supabaseUrl}/storage/v1/object/${CFG.storageBucket}/${path}`, {
      method: 'POST', headers: { apikey: CFG.supabaseAnonKey,
        Authorization: 'Bearer ' + supaToken, 'Content-Type': 'image/webp' }, body: blob });
    if (!res.ok) throw new Error('فشل رفع الصورة: ' + res.status);
    return `${CFG.supabaseUrl}/storage/v1/object/public/${CFG.storageBucket}/${path}`;
  }
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob);
  });
}

/* ---------- Router & events ---------- */
function render() {
  const hash = decodeURIComponent(location.hash.replace(/^#\/?/, '')) || 'home';
  const slash = hash.indexOf('/');
  const page = slash < 0 ? hash : hash.slice(0, slash);
  const arg = slash < 0 ? '' : hash.slice(slash + 1);
  const views = { home: homeView, guide: guideView, courses: coursesView,
    updates: updatesView, student: studentView, sources: sourcesView,
    contact: contactView, admin: adminView,
    gov: () => govView(arg), uni: () => uniView(arg), dep: () => depView(arg) };
  $('#app').innerHTML = (views[page] || homeView)();
  document.querySelectorAll('[data-scroll]').forEach(b =>
    b.onclick = () => document.getElementById(b.dataset.scroll)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  window.scrollTo({ top: 0 });
  bind(page);
}
function bind(page) {
  document.querySelectorAll('[data-go]').forEach(b =>
    b.onclick = () => location.hash = b.dataset.go);
  document.querySelectorAll('[data-chip]').forEach(b => b.onclick = () => {
    sessionStorage.setItem('khotwa-spec', b.dataset.chip);
    sessionStorage.removeItem('khotwa-q');
    location.hash = 'guide';
  });
  const hs = $('#heroSearch');
  if (hs) hs.onsubmit = e => { e.preventDefault();
    sessionStorage.setItem('khotwa-q', new FormData(hs).get('q'));
    location.hash = 'guide'; };
  if (page === 'guide') {
    const q = $('#q'), gov = $('#govFilter'), spec = $('#specFilter'), bg = $('#bgFilter');
    q.value = sessionStorage.getItem('khotwa-q') || '';
    spec.value = sessionStorage.getItem('khotwa-spec') || '';
    sessionStorage.removeItem('khotwa-spec');
    const upd = () => { $('#results').innerHTML = searchResults(q.value, gov.value, spec.value, bg.value);
      document.querySelectorAll('#results [data-go]').forEach(b =>
        b.onclick = () => location.hash = b.dataset.go); };
    q.oninput = gov.onchange = spec.onchange = bg.onchange = upd; upd();
  }
  if (page === 'courses') {
    const q = $('#cq'), open = $('#copen'), uni = $('#cuni');
    const upd = () => { $('#courseGrid').innerHTML = groupedCourses(vis(DB.courses).filter(c =>
      (!q.value || norm([c.name, c.description, c.department, c.university].join(' ')).includes(norm(q.value))) &&
      (!uni.value || c.university === uni.value) &&
      (open.value === '' || String(c.registration_open ? 1 : 0) === open.value)
    )).map(courseCard).join('') || '<div class="missing">ما لقينا كورس مطابق — جرّب كلمة ثانية أو شيل الفلتر.</div>'; };
    q.oninput = open.onchange = uni.onchange = upd; upd();
  }
  if (page === 'admin') bindAdmin();
}
function bindAdmin() {
  const login = $('#loginForm');
  if (login) {
    login.onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(login);
      try {
        if (SUPA) {
          const r = await supaFetch('/auth/v1/token?grant_type=password', {
            method: 'POST', body: JSON.stringify(
              { email: fd.get('email'), password: fd.get('password') }) });
          supaToken = r.access_token;
          sessionStorage.setItem('khotwa-supa-token', supaToken);
          await loadDB();
        } else {
          const pass = localStorage.getItem('khotwa-admin-pass') || 'khotwa-admin';
          if (fd.get('password') !== pass) throw new Error('كلمة المرور غير صحيحة');
        }
        adminAuthed = true; sessionStorage.setItem('khotwa-admin', '1'); render();
      } catch (err) { $('#loginErr').innerHTML = `<div class="notice err">${esc(err.message)}</div>`; }
    };
    return;
  }
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    adminTab = b.dataset.tab; editing = null; render(); });
  const lo = $('#logoutBtn');
  if (lo) lo.onclick = () => { adminAuthed = false; supaToken = '';
    sessionStorage.removeItem('khotwa-admin');
    sessionStorage.removeItem('khotwa-supa-token'); render(); };
  const q = $('#adminQ');
  if (q) q.oninput = () => document.querySelectorAll('#adminRows tr').forEach(tr =>
    tr.style.display = tr.dataset.search.includes(norm(q.value)) ? '' : 'none');
  const add = $('#addBtn');
  if (add) add.onclick = () => { editing = { visible: true }; render();
    $('#editForm')?.scrollIntoView({ behavior: 'smooth' }); };
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    editing = structuredClone(DB[adminTab].find(r => r.id === b.dataset.edit));
    render(); $('#editForm')?.scrollIntoView({ behavior: 'smooth' }); });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const rec = DB[adminTab].find(r => r.id === b.dataset.del);
    if (!confirm('تأكيد حذف: ' + (rec.name || rec.department || rec.title) + '؟')) return;
    DB[adminTab] = DB[adminTab].filter(r => r.id !== b.dataset.del);
    if (SUPA && supaToken) await supaFetch(
      `/rest/v1/${adminTab}?id=eq.${encodeURIComponent(b.dataset.del)}`, { method: 'DELETE' });
    await saveDB(); editing = null; render();
  });
  const form = $('#editForm');
  if (form) {
    form.querySelectorAll('[data-upload]').forEach(inp => inp.onchange = async () => {
      if (!inp.files[0]) return;
      const url = await uploadImage(inp.files[0]);
      form.elements[inp.dataset.upload].value = url;
      inp.insertAdjacentHTML('afterend', `<img class="preview" src="${url}" alt="">`);
    });
    $('#cancelEdit').onclick = () => { editing = null; render(); };
    form.onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(form), ent = ENTITIES[adminTab];
      const rec = editing.id ? editing : { id: adminTab.slice(0, 3) + '-' + Date.now() };
      for (const [key, , type] of ent.fields) {
        if (type === 'check') rec[key] = form.elements[key].checked;
        else if (type === 'lines') rec[key] = String(fd.get(key) || '')
          .split('\n').map(s => s.trim()).filter(Boolean);
        else if (type === 'number') rec[key] = fd.get(key) === '' ? null : Number(fd.get(key));
        else rec[key] = String(fd.get(key) || '').trim();
      }
      if (adminTab === 'departments') rec.updated_at = new Date().toISOString();
      if (adminTab === 'announcements' && !rec.created_at)
        rec.created_at = new Date().toISOString();
      const i = DB[adminTab].findIndex(r => r.id === rec.id);
      if (i >= 0) DB[adminTab][i] = rec; else DB[adminTab].push(rec);
      try { await saveDB(); editing = null; render(); }
      catch (err) { $('#editMsg').innerHTML =
        `<div class="notice err">لم يتم الحفظ: ${esc(err.message)}</div>`; }
    };
  }
  const sf = $('#settingsForm');
  if (sf) {
    sf.querySelectorAll('[data-upload]').forEach(inp => inp.onchange = async () => {
      if (!inp.files[0]) return;
      sf.elements[inp.dataset.upload].value = await uploadImage(inp.files[0]);
    });
    sf.onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(sf);
      Object.assign(DB.settings, { hero_title: fd.get('hero_title'),
        hero_text: fd.get('hero_text'), student_guide: fd.get('student_guide'),
        logo_url: fd.get('logo_url') });
      if (fd.get('admin_pass'))
        localStorage.setItem('khotwa-admin-pass', fd.get('admin_pass'));
      await saveDB(); render();
    };
  }
  const ex = $('#exportBtn');
  if (ex) ex.onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(DB, null, 2)],
      { type: 'application/json' }));
    a.download = 'khotwa-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
  };
  const im = $('#importFile');
  if (im) im.onchange = async () => {
    if (!im.files[0] || !confirm('استعادة النسخة ستحل محل البيانات الحالية. متابعة؟')) return;
    DB = JSON.parse(await im.files[0].text());
    await saveDB(); render();
  };
}

document.querySelectorAll('[data-nav]').forEach(b =>
  b.onclick = () => location.hash = b.dataset.nav);
window.addEventListener('hashchange', render);

let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); installPrompt = e; $('#installBtn').hidden = false;
});
$('#installBtn').onclick = async () => {
  if (installPrompt) { installPrompt.prompt(); await installPrompt.userChoice; }
  else alert('للتثبيت على iPhone: زر المشاركة ← إضافة إلى الشاشة الرئيسية. على Android: قائمة المتصفح ← تثبيت التطبيق.');
};
if ('serviceWorker' in navigator)
  navigator.serviceWorker.register('sw.js').catch(() => {});

loadDB().then(() => { applySettings(); render();
  setTimeout(() => $('#splash').classList.add('hide'), 650);
}).catch(err => { $('#app').innerHTML =
  `<div class="notice err">تعذر تحميل البيانات: ${esc(err.message)}</div>`;
  $('#splash').classList.add('hide'); });

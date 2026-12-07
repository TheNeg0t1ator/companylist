// Which advertised jobs are interesting, and where are they? Pure functions, no network.
import { slug } from '../../site/js/core.js';

/** lower case, no accents, single spaces */
const plain = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Titles that are never what we are after, whatever else they say.
const NEVER = new RegExp([
  'sales|account (manager|executive)|business develop|vertrieb|marketing|communications? (manager|specialist)',
  'recruit|talent|human resources|\\bhr\\b|personal(referent|sachbearbeiter)|finance|accountant|accounting|buchhalt|controlling',
  'procurement|purchas|\\bbuyer\\b|einkauf|\\blegal\\b|counsel|lawyer|paralegal|office manager|assistant|receptionist|assistenz',
  'warehouse|\\blager|logistic|supply chain|driver license|chauffeur|cleaner|catering',
  'ausbildung|auszubildende|apprentice|alternan|duales studium|dual(er)? student|werkstudent|working student|schuler',
  'initiativbewerbung|spontaneous|speculative|open application|candidature spontanee|open sollicitatie',
  'data (scientist|engineer|analyst)|\\bsap\\b|\\berp\\b|salesforce|help ?desk|it support|web ?developer|front.?end|full.?stack|back.?end|devops|\\bcloud\\b|scrum master',
  'product (manager|owner|marketing)|project (manager|leader|coordinator)|projektleiter|program manager|chef de projet',
  'technical writer|translator|\\btrainer\\b|kundendienst|customer (success|service)',
  // production floor, building maintenance, internal IT, and cost or product management
  'maschinenbediener|\\boperator\\b|produktionsleiter|production manager|produktionstechniker|elektroniker.{0,12}fertigung',
  'betriebstechnik|instandhaltung|gebaudetechnik|cost manager|product lead|^it |network system engineer|teamcenter|data warehous|mensen$',
  // plain Java or data-platform software is not what is looked for
  '^(?!.*(c\\+\\+|embedded)).*\\bjava\\b|data technolog',
].join('|'));

// Strong: electronics, embedded and chip work wherever it is advertised.
const STRONG = [
  [/embedded|\bfirmware|microcontroller|mikrocontroller|\bmcu\b|bare.?metal|\brtos\b|zephyr/, ['embedded']],
  [/linux (kernel|bsp|driver)|kernel (engineer|developer|entwickler)|device driver|driver (engineer|developer)|\bbsp\b|yocto|low.level (software|programm)/, ['embedded', 'software']],
  [/\bfpga|\bvhdl\b|verilog|\brtl\b|logic design/, ['fpga']],
  [/\basic\b|\bsoc\b|chip.?design|\bic[ -](design|layout)|\bvlsi\b|silicon (design|validation|verification)|physical design|\bdft\b|\bsta\b|standard cell|semiconductor design|digital (ic )?design/, ['asic']],
  [/analog|analogue|mixed.?signal/, ['analog']],
  [/\brf\b|\brfic\b|radio.?frequency|antenna|antenne|microwave|mmwave|hochfrequenz|\bhf-(entwickl|ingenieur|engineer)/, ['rf']],
  [/\bpcb\b|printed circuit|leiterplatte|board (design|level|layout)|layout (engineer|designer|entwickler)/, ['pcb', 'hardware']],
  [/power electronic|leistungselektronik|vermogenselektronica|electronique de puissance|\bsmps\b|power (supply|converter) (design|engineer)/, ['power', 'hardware']],
  [/signal (integrity|processing)|signalverarbeitung|\bdsp\b/, ['dsp']],
  [/\bemc\b|\bemv\b|\bcem\b|\besd (engineer|design)/, ['test', 'hardware']],
  [/hardware[ -]?(design|engineer|develop|entwickl|ontwikkel|architect|test|valid|verif)|hardwareentwickl|hardware ontwerp|ingenieur(e)? hardware|hardware ingenieur/, ['hardware']],
  [/electronics?[ -](design|engineer|develop|technician|specialist|architect)|electronic (design|hardware)|elektronik|elektronica|electronique|elettronic|electronica\b|electronico/, ['hardware']],
  [/\bplc\b|hardware[- ]in[- ]the[- ]loop|\bhil\b/, ['embedded', 'test']],
];

// Weak: only counts at a company that does electronics or embedded work, not at a broad conglomerate.
const WEAK = [
  [/\btest[ -]?(engineer|develop|automation|architect|technician|ingenieur)|testingenieur|testentwickl|\bvalidation\b|\bverification\b|prufingenieur|pruftechnik/, ['test']],
  [/system(s)? (engineer|architect)|systemingenieur|systemarchitekt|systeemingenieur|ingenieur systeme/, ['systems']],
  [/software[ -]?(engineer|develop|architect|ingenieur|entwickl|ontwikkel|design)|softwareentwickl|softwareingenieur|developpeur|c\/?c\+\+|\bc\+\+|\brust (engineer|developer)|compiler|toolchain/, ['software']],
  [/application(s)? engineer|field application|anwendungsingenieur/, ['hardware']],
  [/hardware|electrical (design )?engineer/, ['hardware']],
];

const EXTRA_TAGS = [
  [/secur|crypto|cyber/, 'security'], [/camera|vision|imaging|image/, 'imaging'], [/automotive|vehicle|fahrzeug/, 'automotive'],
  [/space|satellite|avionic/, 'space'], [/robot/, 'robotics'], [/wireless|bluetooth|wi-?fi|\blte\b|\b5g\b/, 'rf'],
];

/** Level as written in the title, '' when it does not say. */
export function levelOf(title) {
  const t = plain(title);
  if (/\bintern(ship)?\b|\bstage\b|stagiair|praktik|\bthesis\b|afstudeer|masterarbeit|bachelorarbeit|abschlussarbeit/.test(t)) return 'internship';
  if (/junior|graduate|\bstarter|entry.level|berufseinsteiger|absolvent|young professional/.test(t)) return 'junior';
  if (/senior|\bsr\.?\b|\blead\b|principal|\bstaff\b|architect|\bhead\b|expert|director|manager|\bfellow\b|teamleiter/.test(t)) return 'senior';
  if (/medior|mid.level/.test(t)) return 'medior';
  return '';
}

/**
 * Tags for a relevant title, or null. `focused` = the company's own work is electronics or embedded,
 * so general titles ("software engineer", "test engineer") count there too.
 */
export function classify(title, { focused = false } = {}) {
  const t = plain(title);
  if (!t || NEVER.test(t)) return null;
  const rules = focused ? [...STRONG, ...WEAK] : STRONG;
  const tags = new Set(rules.filter(([re]) => re.test(t)).flatMap(([, found]) => found));
  if (!tags.size) return null;
  if (/software|developer|entwickl|programm/.test(t) && !/hardware/.test(t)) tags.add('software');
  if (/\btest|validation|verification|verifikation|\bqa\b/.test(t)) tags.add('test');
  for (const [re, tag] of EXTRA_TAGS) if (re.test(t)) tags.add(tag);
  return { tags: [...tags], level: levelOf(title) };
}

const COUNTRIES = {
  Belgium: ['belgium', 'belgie', 'belgique', 'belgien', 'bel', 'be'],
  Netherlands: ['netherlands', 'the netherlands', 'nederland', 'niederlande', 'holland', 'nld', 'nl'],
  Luxembourg: ['luxembourg', 'luxemburg', 'lux', 'lu'],
  Germany: ['germany', 'deutschland', 'allemagne', 'deu', 'de'],
  France: ['france', 'frankreich', 'fra', 'fr'],
  'United Kingdom': ['united kingdom', 'uk', 'gb', 'gbr', 'england', 'scotland', 'wales', 'great britain'],
  Switzerland: ['switzerland', 'schweiz', 'suisse', 'che', 'ch'],
  Austria: ['austria', 'osterreich', 'aut', 'at'],
  Ireland: ['ireland', 'irl', 'ie'],
  Italy: ['italy', 'italia', 'ita', 'it'],
  Spain: ['spain', 'espana', 'esp', 'es'],
  Portugal: ['portugal', 'prt', 'pt'],
  Denmark: ['denmark', 'danmark', 'dnk', 'dk'],
  Norway: ['norway', 'norge', 'nor', 'no'],
  Sweden: ['sweden', 'sverige', 'swe', 'se'],
  Finland: ['finland', 'suomi', 'fin', 'fi'],
  Poland: ['poland', 'polska', 'pol', 'pl'],
  Czechia: ['czechia', 'czech republic', 'cze', 'cz'],
  Slovakia: ['slovakia', 'svk', 'sk'],
  Slovenia: ['slovenia', 'svn', 'si'],
  Hungary: ['hungary', 'hun', 'hu'],
  Romania: ['romania', 'rou', 'ro'],
  Bulgaria: ['bulgaria', 'bgr', 'bg'],
  Greece: ['greece', 'grc', 'gr'],
  Croatia: ['croatia', 'hrv', 'hr'],
  Serbia: ['serbia', 'srb', 'rs'],
  Estonia: ['estonia', 'est', 'ee'],
  Latvia: ['latvia', 'lva', 'lv'],
  Lithuania: ['lithuania', 'ltu', 'lt'],
  // outside Europe: recognised so that they can be left out
  'United States': ['united states', 'united states of america', 'usa', 'us'],
  Canada: ['canada', 'can'], India: ['india', 'ind', 'in'], China: ['china', 'chn', 'cn'], Japan: ['japan', 'jpn', 'jp'],
  Taiwan: ['taiwan', 'twn', 'tw'], 'South Korea': ['korea', 'south korea', 'kor', 'kr'], Singapore: ['singapore', 'sgp', 'sg'],
  Malaysia: ['malaysia', 'mys'], Israel: ['israel', 'isr', 'il'], Mexico: ['mexico', 'mex', 'mx'], Brazil: ['brazil', 'brasil', 'bra', 'br'],
  Australia: ['australia', 'aus', 'au'], Egypt: ['egypt', 'egy'], Morocco: ['morocco', 'maroc'], Tunisia: ['tunisia'],
  Turkey: ['turkey', 'turkiye'], Vietnam: ['vietnam', 'viet nam'], Philippines: ['philippines'], Thailand: ['thailand'],
  'United Arab Emirates': ['united arab emirates', 'uae', 'dubai'], 'Costa Rica': ['costa rica'], Armenia: ['armenia'],
};

// Towns that job ads often give without a country.
const CITIES = {
  Belgium: 'brussels|brussel|bruxelles|antwerp|antwerpen|ghent|gent|leuven|louvain|hasselt|genk|mechelen|kortrijk|bruges|brugge|liege|namur|mons|charleroi|louvain-la-neuve|mont-saint-guibert|wavre|nivelles|oudenaarde|zaventem|diegem|vilvoorde|kontich|aalst|roeselare|geel|mol|tessenderlo|ieper|heverlee|zwijnaarde|merelbeke|edegem|hoboken|waregem|sint-niklaas|turnhout|lier|tienen|diest|pelt|lommel|sint-truiden|evere|anderlecht|herstal|angleur',
  Netherlands: 'eindhoven|delft|amsterdam|rotterdam|utrecht|enschede|nijmegen|veldhoven|helmond|hengelo|the hague|den haag|noordwijk|drachten|groningen|apeldoorn|arnhem|breda|tilburg|den bosch|s-hertogenbosch|maastricht|heerlen|leiden|almelo|borne|zwolle|amersfoort|houten|weert|venlo|son en breugel|waalre|geldrop|oss|deventer',
  Luxembourg: 'luxembourg city|betzdorf|esch-sur-alzette|capellen|leudelange|foetz|contern',
};

const NAME_TO_COUNTRY = new Map(Object.entries(COUNTRIES).flatMap(([country, names]) => names.map((n) => [n, country])));

/** The country a location text points at, '' when it cannot be told. `known` are the company's own locations. */
export function countryOf(text, known = []) {
  // "BE-Leuven", "US-AZ-Chandler": the code in front is the country
  const coded = NAME_TO_COUNTRY.get(String(text || '').match(/^([A-Z]{2,3})-[A-Z]/)?.[1]?.toLowerCase());
  if (coded) return coded;
  const parts = plain(text).split(/\s*[,;|/()]\s*|\s+-\s+/).filter(Boolean);
  // full country names anywhere, two or three letter codes only as the first or last part
  for (let i = parts.length - 1; i >= 0; i--) {
    const hit = NAME_TO_COUNTRY.get(parts[i]);
    if (hit && (parts[i].length > 3 || i === parts.length - 1 || i === 0)) return hit;
  }
  const joined = ` ${parts.join(' ')} `;
  for (const [name, country] of NAME_TO_COUNTRY) if (name.length > 5 && joined.includes(` ${name} `)) return country;
  for (const l of known) {
    if (l.city && l.country && joined.includes(` ${plain(l.city)} `)) return l.country;
  }
  for (const [country, cities] of Object.entries(CITIES)) {
    if (new RegExp(`(^| )(${cities})( |$)`).test(joined)) return country;
  }
  return '';
}

export const BENELUX = ['Belgium', 'Netherlands', 'Luxembourg'];
const OUTSIDE = new Set(['United States', 'Canada', 'India', 'China', 'Japan', 'Taiwan', 'South Korea', 'Singapore', 'Malaysia',
  'Israel', 'Mexico', 'Brazil', 'Australia', 'Egypt', 'Morocco', 'Tunisia', 'Turkey', 'Vietnam', 'Philippines', 'Thailand',
  'United Arab Emirates', 'Costa Rica', 'Armenia']);
export const isEurope = (country) => !!country && !OUTSIDE.has(country) && country in COUNTRIES;

/** The town in a location text, '' when there is none to be sure of. */
export function cityOf(text, country, known = []) {
  const t = ` ${plain(text)} `;
  const own = known.find((l) => l.city && l.country === country && t.includes(plain(l.city)));
  if (own) return own.city;
  const names = new Set((COUNTRIES[country] || []));
  for (const part of String(text || '').split(/\s*[,;|/()]\s*|\s+-\s+/)) {
    const p = plain(part);
    // skip countries, regions, counts ("2 Locations"), remote work and street-like text
    if (!p || p.length < 3 || p.length > 30 || names.has(p) || NAME_TO_COUNTRY.has(p) || /\d|remote|hybrid|home|location|multiple|various|office|campus|region|area/.test(p)) continue;
    return part.trim();
  }
  return '';
}

/**
 * Turn raw postings of one company into additions: relevant, in Europe, not listed yet,
 * one listing per title (with all its places). Benelux first.
 */
export function selectJobs(company, postings, existingJobs, { focused, maxElsewhere = 5, global = false } = {}) {
  const known = company.locations || [];
  const haveTitle = new Set(existingJobs.filter((j) => j.companyId === company.id).map((j) => slug(j.title)));
  const haveUrl = new Set(existingJobs.map((j) => urlKey(j.url)));
  const home = new Set(known.map((l) => l.country).filter(Boolean));
  const byTitle = new Map();
  const byPage = new Map(); // the same ad under a second address, e.g. another language folder
  for (const p of postings) {
    const title = cleanTitle(p.title);
    const found = classify(title, { focused });
    if (!found || !p.url) continue;
    // "Embedded Engineer – Eindhoven": some sites only name the town in the title
    const named = title.split(/\s*[–|]\s*|\s+-\s+/).slice(1).find((part) => countryOf(part, known));
    const texts = p.locations?.length ? p.locations : named ? [named] : [];
    const places = (texts.length ? texts : p.country ? [''] : []).map((text) => {
      const country = countryOf(text, known) || (p.country ? countryOf(p.country) : '');
      return { country, city: cityOf(text, country, known) };
    }).filter((x) => isEurope(x.country));
    // no place stated: keep it without one, but only for a company that is in Europe and not worldwide
    const unplaced = !texts.length && !p.country && !global && home.size > 0 && [...home].every(isEurope);
    if (!places.length && !unplaced) continue;
    const page = urlKey(p.url).split('/').pop();
    let key = slug(title);
    if (page.length > 12 && byPage.has(page)) key = byPage.get(page);
    else byPage.set(page, key);
    if (!key || haveTitle.has(key) || haveUrl.has(urlKey(p.url))) continue;
    const benelux = unplaced ? [...home].some((c) => BENELUX.includes(c)) : places.some((x) => BENELUX.includes(x.country));
    const entry = byTitle.get(key) || { title, url: p.url, ...found, places: [], benelux: false };
    if (benelux && !entry.benelux) entry.url = p.url;
    entry.benelux ||= benelux;
    for (const x of places) {
      if (!entry.places.some((y) => y.city === x.city && y.country === x.country)) entry.places.push(x);
    }
    byTitle.set(key, entry);
  }
  const all = [...byTitle.values()];
  const near = ['Germany', 'France', 'United Kingdom', 'Switzerland', 'Austria'];
  const countries = (j) => (j.places.length ? j.places.map((x) => x.country) : [...home]);
  const rank = (j) => (countries(j).some((c) => near.includes(c)) ? 0 : 1) + (j.level === 'senior' ? 0.5 : 0);
  const elsewhere = all.filter((j) => !j.benelux).sort((a, b) => rank(a) - rank(b));
  return { picked: [...all.filter((j) => j.benelux), ...elsewhere.slice(0, maxElsewhere)], found: all.length };
}

/** Drop "(m/f/d)" and the like. */
export function cleanTitle(title) {
  return String(title || '')
    .replace(/\s*[([]\s*(all genders?|[mwfdvhx](\s*[/|,]\s*[mwfdvhx*]){1,3}|gn|h\/f|f\/h)\s*[)\]]\*?/gi, '')
    .replace(/\s+[mwfdvhx](\/[mwfdvhx*]){1,3}\b/gi, '')
    .replace(/\s+(\d{2,3}\s*-\s*)?\d{2,3}\s*%/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s\-–|,]+$/, '')
    .trim();
}

export function urlKey(url) {
  // the query can carry the job id (?gh_jid=1), so only tracking parameters are dropped
  return String(url || '').toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/#.*$/, '')
    .replace(/([?&])(utm_[a-z]+|source|src|ref)=[^&]*/g, '$1')
    .replace(/[?&]+$/, '')
    .replace(/\/+(\?|$)/, '$1');
}

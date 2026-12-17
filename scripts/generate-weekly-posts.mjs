// Génère chaque semaine des brouillons de posts (X + Facebook) à partir de la base.
// Usage : DATABASE_URL=... node scripts/generate-weekly-posts.mjs
// Sortie : markdown sur la sortie standard (et dans posts-semaine.md).
import postgres from "postgres";
import { writeFileSync } from "node:fs";

const SITE = "www.trouvemonehpad.fr";
const MIN_PRIX = 10; // nb minimum de prix renseignés pour retenir un département
const MIN_NOTES = 20; // nb minimum de notes HAS pour parler de part de notes A

const DEPARTEMENTS = {
  "01": "Ain", "02": "Aisne", "03": "Allier", "04": "Alpes-de-Haute-Provence",
  "05": "Hautes-Alpes", "06": "Alpes-Maritimes", "07": "Ardèche", "08": "Ardennes",
  "09": "Ariège", "10": "Aube", "11": "Aude", "12": "Aveyron",
  "13": "Bouches-du-Rhône", "14": "Calvados", "15": "Cantal", "16": "Charente",
  "17": "Charente-Maritime", "18": "Cher", "19": "Corrèze", "2A": "Corse-du-Sud",
  "2B": "Haute-Corse", "21": "Côte-d'Or", "22": "Côtes-d'Armor", "23": "Creuse",
  "24": "Dordogne", "25": "Doubs", "26": "Drôme", "27": "Eure",
  "28": "Eure-et-Loir", "29": "Finistère", "30": "Gard", "31": "Haute-Garonne",
  "32": "Gers", "33": "Gironde", "34": "Hérault", "35": "Ille-et-Vilaine",
  "36": "Indre", "37": "Indre-et-Loire", "38": "Isère", "39": "Jura",
  "40": "Landes", "41": "Loir-et-Cher", "42": "Loire", "43": "Haute-Loire",
  "44": "Loire-Atlantique", "45": "Loiret", "46": "Lot", "47": "Lot-et-Garonne",
  "48": "Lozère", "49": "Maine-et-Loire", "50": "Manche", "51": "Marne",
  "52": "Haute-Marne", "53": "Mayenne", "54": "Meurthe-et-Moselle", "55": "Meuse",
  "56": "Morbihan", "57": "Moselle", "58": "Nièvre", "59": "Nord",
  "60": "Oise", "61": "Orne", "62": "Pas-de-Calais", "63": "Puy-de-Dôme",
  "64": "Pyrénées-Atlantiques", "65": "Hautes-Pyrénées", "66": "Pyrénées-Orientales",
  "67": "Bas-Rhin", "68": "Haut-Rhin", "69": "Rhône", "70": "Haute-Saône",
  "71": "Saône-et-Loire", "72": "Sarthe", "73": "Savoie", "74": "Haute-Savoie",
  "75": "Paris", "76": "Seine-Maritime", "77": "Seine-et-Marne", "78": "Yvelines",
  "79": "Deux-Sèvres", "80": "Somme", "81": "Tarn", "82": "Tarn-et-Garonne",
  "83": "Var", "84": "Vaucluse", "85": "Vendée", "86": "Vienne",
  "87": "Haute-Vienne", "88": "Vosges", "89": "Yonne", "90": "Territoire de Belfort",
  "91": "Essonne", "92": "Hauts-de-Seine", "93": "Seine-Saint-Denis",
  "94": "Val-de-Marne", "95": "Val-d'Oise",
};

const REGIONS = {
  "Île-de-France": ["75", "77", "78", "91", "92", "93", "94", "95"],
  "Hauts-de-France": ["02", "59", "60", "62", "80"],
  "Normandie": ["14", "27", "50", "61", "76"],
  "Bretagne": ["22", "29", "35", "56"],
  "Pays de la Loire": ["44", "49", "53", "72", "85"],
  "Centre-Val de Loire": ["18", "28", "36", "37", "41", "45"],
  "Bourgogne-Franche-Comté": ["21", "25", "39", "58", "70", "71", "89", "90"],
  "Grand Est": ["08", "10", "51", "52", "54", "55", "57", "67", "68", "88"],
  "Auvergne-Rhône-Alpes": ["01", "03", "07", "15", "26", "38", "42", "43", "63", "69", "73", "74"],
  "Nouvelle-Aquitaine": ["16", "17", "19", "23", "24", "33", "40", "47", "64", "79", "86", "87"],
  "Occitanie": ["09", "11", "12", "30", "31", "32", "34", "46", "48", "65", "66", "81", "82"],
  "Provence-Alpes-Côte d'Azur": ["04", "05", "06", "13", "83", "84"],
};

const HASHTAGS = {
  "Île-de-France": "#IledeFrance", "Hauts-de-France": "#HautsdeFrance",
  "Normandie": "#Normandie", "Bretagne": "#Bretagne", "Pays de la Loire": "#PaysdelaLoire",
  "Centre-Val de Loire": "#CentreValdeLoire", "Bourgogne-Franche-Comté": "#BourgogneFrancheComte",
  "Grand Est": "#GrandEst", "Auvergne-Rhône-Alpes": "#AuvergneRhoneAlpes",
  "Nouvelle-Aquitaine": "#NouvelleAquitaine", "Occitanie": "#Occitanie",
  "Provence-Alpes-Côte d'Azur": "#PACA",
};

const eur = (n) => `${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ")} €`;
// X compte les liens pour 23 caractères
const lenX = (t) => t.replace(SITE, "x".repeat(23)).length;

function numeroSemaine(d = new Date()) {
  const debut = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.floor((d.getTime() - debut) / (7 * 24 * 3600 * 1000));
}

const sql = postgres(process.env.DATABASE_URL, { ssl: "require", max: 1 });
const lignes = await sql`
  SELECT e.department_code AS code,
         COUNT(p.accommodation_price_single)::int AS nb_prix,
         AVG(p.accommodation_price_single)::float8 * 30.4 AS prix_mensuel,
         COUNT(e.has_quality_grade)::int AS nb_notes,
         COUNT(*) FILTER (WHERE e.has_quality_grade = 'A')::int AS nb_a
  FROM ehpad_establishments e
  LEFT JOIN ehpad_pricing p ON p.finess_geo = e.finess_geo
  GROUP BY e.department_code`;
await sql.end();

const parCode = new Map(lignes.map((l) => [l.code, l]));

// Régions exploitables : au moins 3 départements avec assez de prix.
const exploitables = Object.entries(REGIONS).filter(
  ([, codes]) => codes.filter((c) => (parCode.get(c)?.nb_prix ?? 0) >= MIN_PRIX).length >= 3,
);
const [region, codes] = exploitables[numeroSemaine() % exploitables.length];
const tag = HASHTAGS[region];

// --- Post prix : 4 départements les plus chers + le moins cher (max 5 lignes)
const dep = codes
  .map((c) => ({ c, nom: DEPARTEMENTS[c], ...parCode.get(c) }))
  .filter((d) => d.nb_prix >= MIN_PRIX)
  .sort((a, b) => b.prix_mensuel - a.prix_mensuel);
let choix = dep.length <= 5 ? dep : [...dep.slice(0, 4), dep[dep.length - 1]];

const construireX = (liste) =>
  `${region} : prix moyen d'hébergement en EHPAD (chambre seule, hors dépendance), par mois :\n\n` +
  liste.map((d) => `${d.nom} : ${eur(d.prix_mensuel)}`).join("\n") +
  `\n\n${SITE} #EHPAD ${tag}`;
let postX1 = construireX(choix);
while (lenX(postX1) > 280 && choix.length > 3) {
  choix = choix.slice(0, -1);
  postX1 = construireX(choix);
}

const postFB1 =
  `Combien coûte l'hébergement en EHPAD (${region}) ?\n\n` +
  `Prix moyen par mois, en chambre seule, hors dépendance :\n` +
  choix.map((d) => `• ${d.nom} : ${eur(d.prix_mensuel)}`).join("\n") +
  `\n\nCe sont des moyennes : chaque établissement fixe son propre tarif, et la dépendance s'ajoute selon le GIR. ` +
  `Retrouvez les tarifs et les notes de la HAS de chaque EHPAD, sans inscription :\n\n${SITE}`;

// --- Post notes HAS : seulement si au moins 3 départements avec assez de notes
const notes = codes
  .map((c) => ({ c, nom: DEPARTEMENTS[c], ...parCode.get(c) }))
  .filter((d) => d.nb_notes >= MIN_NOTES)
  .map((d) => ({ ...d, part: (100 * d.nb_a) / d.nb_notes }))
  .sort((a, b) => b.part - a.part)
  .slice(0, 3);

let postX2 = null;
let postFB2 = null;
if (notes.length >= 3) {
  const lignesNotes = notes.map((d) => `${d.nom} ${Math.round(d.part)} %`);
  postX2 =
    `${region} : part des EHPAD évalués par la HAS qui obtiennent la note A.\n\n` +
    lignesNotes.join("\n") +
    `\n\nLa note dépend de l'établissement, pas du département.\n\n${SITE} #EHPAD #HAS`;
  postFB2 =
    `${region} : dans quels départements trouve-t-on le plus d'EHPAD notés A par la HAS ?\n\n` +
    notes.map((d) => `• ${d.nom} : ${Math.round(d.part)} % des établissements évalués`).join("\n") +
    `\n\nAttention : la note dépend de chaque établissement, pas du département, et une évaluation peut être ancienne. ` +
    `Consultez la note et sa date sur la fiche de chaque EHPAD :\n\n${SITE}`;
}

const lienX = (texte) => `https://x.com/intent/post?text=${encodeURIComponent(texte).replace(/\(/g, "%28").replace(/\)/g, "%29")}`;
const bloc = (titre, texte, x) =>
  `### ${titre}\n\n\`\`\`\n${texte}\n\`\`\`\n` +
  (x ? `(X : ${lenX(texte)}/280 caractères) [Publier sur X](${lienX(texte)})\n` : "") +
  "\n";

let md = `## Posts de la semaine : ${region}\n\n`;
md += `Données issues de la base (départements avec au moins ${MIN_PRIX} prix renseignés). Relis avant de publier.\n\n`;
md += bloc("X : prix", postX1, true) + bloc("Facebook : prix", postFB1, false);
if (postX2) md += bloc("X : notes HAS", postX2, true) + bloc("Facebook : notes HAS", postFB2, false);
else md += `Pas de post « notes HAS » cette semaine : moins de 3 départements avec ${MIN_NOTES} notes ou plus.\n`;

writeFileSync("posts-semaine.md", md);
console.log(md);

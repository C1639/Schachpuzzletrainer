// ESLint fuer static/js (Code-Pruefung C6). Einmalig im Projektordner:
//     npm install --save-dev eslint globals
// Danach laeuft es in "python tools/selftest.py" mit (sonst wird es uebersprungen).
// Fehler (bricht den Selbsttest): no-undef - ein Name, den es nirgends gibt (Tippfehler).
// Warnungen (nur gezaehlt): == statt ===, leere catch-Bloecke.
import globals from "globals";

const shared = {
  rules: {
    "no-undef": "error",
    "eqeqeq": ["warn", "smart"],
    "no-empty": ["warn", { allowEmptyCatch: false }],
  },
};
// Globale Namen, die ein Skript fuer die anderen bereitstellt
const project = {
  api: "readonly", PT: "readonly", Spirit: "readonly",
};

export default [
  { ignores: ["static/js/vendor/**"] },
  {
    files: ["static/js/**/*.js"],
    languageOptions: { ecmaVersion: "latest", sourceType: "script",
                       globals: { ...globals.browser, ...project } },
    ...shared,
  },
  {
    files: ["static/js/app.js", "static/js/board3d.js", "static/js/lib/**/*.js"],
    languageOptions: { ecmaVersion: "latest", sourceType: "module",
                       globals: { ...globals.browser, ...project } },
    ...shared,
  },
];

import esbuild from "esbuild";
import process from "node:process";
/* `node:module` plutôt que le paquet `builtin-modules` : Node fournit la
   même liste nativement depuis longtemps, et la revue Obsidian signale
   `builtin-modules` comme dépendance à remplacer (module-replacements).
   Une dépendance de moins à installer et à auditer. */
import { builtinModules } from "node:module";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

/* Les deux graphies doivent être externes : `require("fs")` comme
   `require("node:fs")`. builtinModules ne renvoie que la forme nue. */
const builtins = [...builtinModules, ...builtinModules.map((m) => `node:${m}`)];

const prod = process.argv[2] === "production";

const options = {
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "@codemirror/state", "@codemirror/view", "@codemirror/language", "@codemirror/commands", ...builtins],
  format: "cjs",
  target: "es2018",
  outfile: "main.js",
  sourcemap: prod ? false : "inline",
  minify: prod,
  plugins: prod ? [{
    name: "compact-i18n",
    setup(build) {
      build.onResolve({ filter: /^feuillets:compact-i18n$/ }, () => ({ path: "dictionaries", namespace: "compact-i18n" }));
      build.onLoad({ filter: /src\/i18n\/index\.ts$/ }, async (args) => {
        let contents = await readFile(args.path, "utf8");
        contents = contents.replace(/import \{ (?:fr|en|es) \} from "\.\/(?:fr|en|es)\.js";\n/g, "");
        contents = contents.replace('import { de, germanPluralParams } from "./de.js";', 'import { germanPluralParams } from "./de.js";\nimport { dictionaries } from "feuillets:compact-i18n";');
        contents = contents.replace('import { ptBR, portuguesePluralParams } from "./pt-br.js";', 'import { portuguesePluralParams } from "./pt-br.js";');
        contents = contents.replace('import { tr, turkishPluralParams } from "./tr.js";', 'import { turkishPluralParams } from "./tr.js";');
        contents = contents.replace('const LOCALES: Record<Locale, LocaleDict> = { fr, en, es, de, "pt-br": ptBR, tr };', 'const LOCALES: Record<Locale, LocaleDict> = dictionaries;');
        return { contents, loader: "ts", resolveDir: new URL("./src/i18n/", import.meta.url).pathname };
      });
      build.onLoad({ filter: /.*/, namespace: "compact-i18n" }, async () => {
        const locales = ["fr", "en", "es", "de", "pt-br", "tr"];
        const dictionaries = {};
        for (const locale of locales) {
          const source = await readFile(new URL(`./src/i18n/${locale}.ts`, import.meta.url), "utf8");
          const code = esbuild.transformSync(source, { loader: "ts", format: "cjs" }).code;
          const module = { exports: {} };
          runInNewContext(code, { exports: module.exports, module });
          dictionaries[locale] = module.exports[locale === "pt-br" ? "ptBR" : locale];
        }
        const keys = Object.keys(dictionaries.en);
        for (const locale of locales) {
          if (Object.keys(dictionaries[locale]).length !== keys.length || keys.some((key) => !Object.hasOwn(dictionaries[locale], key))) {
            throw new Error(`Dictionary keys do not match English: ${locale}`);
          }
        }
        const values = locales.map((locale) => keys.map((key) => dictionaries[locale][key]));
        const contents = `const keys = ${JSON.stringify(keys)}; const values = ${JSON.stringify(values)}; export const dictionaries = Object.fromEntries(${JSON.stringify(locales)}.map((locale, index) => [locale, Object.fromEntries(keys.map((key, i) => [key, values[index][i]]))]));`;
        const module = { exports: {} };
        const compiled = esbuild.transformSync(contents, { loader: "js", format: "cjs" }).code;
        runInNewContext(compiled, { exports: module.exports, module });
        for (const locale of locales) {
          for (const key of keys) {
            if (module.exports.dictionaries[locale][key] !== dictionaries[locale][key]) {
              throw new Error(`Dictionary value changed: ${locale} / ${key}`);
            }
          }
        }
        return { contents, loader: "js" };
      });
    }
  }] : [],
  logLevel: "info"
};

if (prod) {
  await esbuild.build(options);
} else {
  const ctx = await esbuild.context(options);
  await ctx.watch();
}

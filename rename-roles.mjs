// Premier CRM — role rename
//   end_user -> maker | admin -> checker | system_admin -> approver | super_admin -> admin
// Run ONCE from the project root:   node rename-roles.mjs --dry   (preview)
//                                   node rename-roles.mjs         (apply)
import fs from "fs";
import path from "path";

const DRY = process.argv.includes("--dry");
const GUARD = ".roles-renamed";
if (!DRY && fs.existsSync(GUARD)) {
  console.error("Already applied once (found .roles-renamed). Running again would corrupt roles. Aborting.");
  process.exit(1);
}

const CODE = { end_user: "maker", admin: "checker", system_admin: "approver", super_admin: "admin" };
const LABEL = { "End User": "Maker", "Admin": "Checker", "System Admin": "Approver", "Sys Admin": "Approver", "Super Admin": "Admin" };

const ROOTS = [
  ["app", [".php"]],
  ["routes", [".php"]],
  ["database/seeders", [".php"]],
  ["resources/views", [".php"]],
  ["textile-frontend/src", [".js", ".jsx"]],
];

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") walk(p, exts, out); }
    else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}

const TOK = "(?:super_admin|system_admin|end_user|admin)";
const mapList = (s) => s.split(",").map((t) => CODE[t]).join(",");

function transform(src) {
  let s = src;
  // 1. unquoted object keys / property access:  admin: ...   x.admin
  s = s.replace(/(?<![\w'"`.$>-])admin(?=\s*:(?!:))/g, "checker");
  s = s.replace(/(?<=\.)admin\b(?!\s*\()/g, "checker");
  // 2. quoted strings that are a role or a comma list of roles
  s = s.replace(new RegExp(`(['"\`])(${TOK}(?:,${TOK})*)\\1`, "g"), (_, q, list) => q + mapList(list) + q);
  // 3. validation rule  in:admin,end_user
  s = s.replace(new RegExp(`\\bin:(${TOK}(?:,${TOK})*)`, "g"), (_, list) => "in:" + mapList(list));
  // 4. remaining bare tokens (keys, comments)
  s = s.replace(/\b(super_admin|system_admin|end_user)\b/g, (m) => CODE[m]);
  s = s.replace(/\bend_users\b/g, "makers");
  // 5. visible labels (the "Admin Master" menu is kept as is)
  s = s.replace(/\b(Super Admin|System Admin|Sys Admin|End User|Admin)(s?)\b(?!\s+Master)/g, (_, w, pl) => LABEL[w] + pl);
  s = s.replace(/\bEnd Users\b/g, "Makers");
  // 6. fix a/an after the swap ("an Maker" -> "a Maker", "a Approver" -> "an Approver")
  s = s.replace(/\b(a|an)(\s+)(Checker|Maker|Approver|Admin)\b/gi, (m, art, sp, w) => {
    const base = /^[AEIOU]/i.test(w) ? "an" : "a";
    return (art[0] === "A" ? base[0].toUpperCase() + base.slice(1) : base) + sp + w;
  });
  return s;
}

let changed = 0;
for (const [dir, exts] of ROOTS) {
  for (const f of walk(dir, exts)) {
    const src = fs.readFileSync(f, "utf8");
    const out = transform(src);
    if (out !== src) {
      changed++;
      console.log((DRY ? "[dry] " : "") + "updated " + f);
      if (!DRY) fs.writeFileSync(f, out);
    }
  }
}
console.log(`${changed} file(s) ${DRY ? "would change" : "changed"}.`);
if (!DRY) fs.writeFileSync(GUARD, new Date().toISOString());
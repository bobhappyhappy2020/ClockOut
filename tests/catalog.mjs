import { readFileSync } from "node:fs";

/**
 * Reads the items and bosses out of the SQL files, so tests use the numbers the
 * game is really installed with instead of a copy of them.
 */

export const readSql = (file) =>
  readFileSync(new URL(`../supabase/${file}`, import.meta.url), "utf8");

const VALUE = /\s*('(?:[^']|'')*'|[\w.-]+)(?:::jsonb)?\s*(,|\)|$)/y;

function parseValue(text) {
  if (!text.startsWith("'")) return JSON.parse(text);
  const string = text.slice(1, -1).replaceAll("''", "'");
  return string.startsWith("{") ? JSON.parse(string) : string;
}

/** The rows of a `values (...), (...)` list, as objects. */
function parseRows(columns, text) {
  const names = columns.split(",").map((name) => name.trim());
  const rows = [];
  for (let at = text.indexOf("("); at !== -1; at = text.indexOf("(", at)) {
    const values = [];
    VALUE.lastIndex = at + 1;
    for (let end = ""; end !== ")"; ) {
      const match = VALUE.exec(text);
      if (!match) throw new Error(`Cannot read: ${text.slice(at, at + 80)}`);
      values.push(parseValue(match[1]));
      end = match[2];
      at = VALUE.lastIndex;
    }
    if (values.length !== names.length) throw new Error(`${names} does not fit ${values}`);
    rows.push(Object.fromEntries(names.map((name, index) => [name, values[index]])));
  }
  return rows;
}

/** Everything the file sets on a table, in order: `where` finds the row, `set` changes it. */
export function changesTo(table, sql) {
  const changes = [];
  const add = (rows, by) => {
    for (const row of rows) changes.push({ where: { [by]: row[by] }, set: row });
  };
  const statements = new RegExp(`^(insert into|update) public\\.${table}\\b[^;]*?;$`, "gms");
  for (const [text] of sql.replace(/^--.*\n/gm, "").matchAll(statements)) {
    const inserted = text.match(/^insert into \S+ \((.*?)\) values\n(.*)on conflict/s);
    const joined = text.match(/from \(values\n(.*)\n\) as v \((.*?)\)/s);
    const single = text.match(/ set\s(.*)where (id|slug|floor) = ('.*?'|\d+)/s);
    if (inserted) add(parseRows(inserted[1], inserted[2]), "id");
    else if (joined) add(parseRows(joined[2], joined[1]), "floor");
    else if (single) {
      const set = [...single[1].matchAll(/(\w+) = ('(?:[^']|'')*'|[\w.-]+)/g)];
      changes.push({
        where: { [single[2]]: parseValue(single[3]) },
        set: Object.fromEntries(set.map(([, name, value]) => [name, parseValue(value)])),
      });
    } else throw new Error(`Cannot read: ${text.slice(0, 80)}`);
  }
  return changes;
}

const matches = (row, where) => Object.entries(where).every(([name, value]) => row[name] === value);

const DEFAULTS = {
  items: {
    energy_delta: 0, happy_delta: 0, life_delta: 0, clears_hospital: false, clears_jail: false,
    str_bonus: 0, def_bonus: 0, spd_bonus: 0, dex_bonus: 0,
    min_level: 1, floor: null, rarity: null, effects: {}, sold: true, replaced_by: null,
  },
  bosses: { crit: 0 },
};

/** The rows a file leaves in a table that was empty. */
export function load(table, sql) {
  const rows = [];
  for (const { where, set } of changesTo(table, sql)) {
    const row = rows.find((known) => matches(known, where));
    if (row) Object.assign(row, set);
    else rows.push({ ...DEFAULTS[table], ...set });
  }
  return rows.sort((a, b) => a.id - b.id);
}

export const ITEMS = load("items", readSql("schema.sql"));
export const BOSSES = load("bosses", readSql("schema.sql"));
/** The gear of the ladder. Event gear has no floor. */
export const GEAR = ITEMS.filter((item) => item.rarity !== null && item.floor !== null);

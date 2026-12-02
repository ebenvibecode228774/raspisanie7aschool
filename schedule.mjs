import { load } from "cheerio";
import { getStore } from "@netlify/blobs";

const SCHOOL_URL = "https://xn----7sbbf6bgdpez4fzb2b.xn--p1ai/raspisanie?cls=7%D0%90";
const DAYS = [
  ["Понедельник", /^(пн|понедельник)(?:\s|$|[·.])/i],
  ["Вторник", /^(вт|вторник)(?:\s|$|[·.])/i],
  ["Среда", /^(ср|среда)(?:\s|$|[·.])/i],
  ["Четверг", /^(чт|четверг)(?:\s|$|[·.])/i],
  ["Пятница", /^(пт|пятница)(?:\s|$|[·.])/i]
];

function cellText($, cell) {
  const clone = $(cell).clone();
  clone.find("br").replaceWith("\n");
  return clone.text()
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function parseTimetable(html) {
  const $ = load(html);
  let result = null;
  for (const table of $("table").toArray()) {
    const rows = $(table).find("tr").toArray();
    let headerIndex = -1;
    let dayColumns = {};
    for (let r = 0; r < Math.min(rows.length, 4); r++) {
      const cells = $(rows[r]).children("th,td").toArray();
      const labels = cells.map(c => cellText($, c));
      const found = {};
      labels.forEach((label, index) => {
        for (const [day, pattern] of DAYS) if (pattern.test(label)) found[day] = index;
      });
      if (Object.keys(found).length >= 5) {
        headerIndex = r;
        dayColumns = found;
        break;
      }
    }
    if (headerIndex < 0) continue;

    const lessons = [];
    for (const row of rows.slice(headerIndex + 1)) {
      const cells = $(row).children("th,td").toArray();
      if (cells.length < 7) continue;
      const num = cellText($, cells[0]).match(/\d+/)?.[0];
      const time = cellText($, cells[1]).replace(/\s+/g, " ");
      if (!num || !/^\d{1,2}:\d{2}/.test(time)) continue;
      const days = {};
      for (const [day, index] of Object.entries(dayColumns)) {
        if (index >= cells.length) continue;
        const value = cellText($, cells[index]);
        if (value && value !== "—" && value !== "-") days[day] = value;
      }
      lessons.push({num, time, days});
    }
    if (lessons.length) { result = lessons; break; }
  }
  if (!result) throw new Error("Не удалось распознать таблицу расписания на сайте школы.");
  return result;
}

function sourceUpdateText(html) {
  const match = html.match(/обновлено\s*([0-9]{4}-[0-9]{2}-[0-9]{2}\s+[0-9]{2}:[0-9]{2})/i);
  return match?.[1] || "";
}

export default async (request) => {
  const store = getStore("school-8-schedule");
  if (request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return Response.json({error:"Некорректный запрос."},{status:400}); }
    const configuredPassword = process.env.ADMIN_PASSWORD;
    if (!configuredPassword) return Response.json({error:"На Netlify не задана переменная ADMIN_PASSWORD."},{status:503});
    if (body.password !== configuredPassword) return Response.json({error:"Неверный пароль."},{status:401});
    if (body.action === "auth") return Response.json({ok:true});
    if (body.action === "save") {
      if (!body.overrides || typeof body.overrides !== "object") return Response.json({error:"Нет данных для сохранения."},{status:400});
      await store.setJSON("7A-overrides", body.overrides);
      return Response.json({ok:true});
    }
    return Response.json({error:"Неизвестное действие."},{status:400});
  }

  if (request.method !== "GET") return new Response("Method Not Allowed",{status:405});
  try {
    const response = await fetch(SCHOOL_URL, {
      headers: {"User-Agent":"Mozilla/5.0 (compatible; SchoolScheduleReader/1.0)"},
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error(`Сайт школы вернул HTTP ${response.status}`);
    const html = await response.text();
    const timetable = parseTimetable(html);
    const overrides = await store.get("7A-overrides", {type:"json"}) || {};
    return Response.json(
      {class:"7А",timetable,overrides,sourceUpdated:sourceUpdateText(html)},
      {headers:{"Cache-Control":"public, max-age=60, s-maxage=60"}}
    );
  } catch (error) {
    return Response.json({error:"Не удалось загрузить расписание школы.",details:error.message},{status:502});
  }
};

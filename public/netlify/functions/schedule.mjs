import { getStore } from "@netlify/blobs";
import * as cheerio from "cheerio";

const SOURCE =
  "https://xn----7sbbf6bgdpez4fzb2b.xn--p1ai/raspisanie?cls=7%D0%90";

export default async (req) => {
  const store = getStore("schedule-7a");

  if (req.method === "POST") {
    const body = await req.json();

    if (body.action === "auth") {
      return Response.json({
        ok: body.password === Netlify.env.get("ADMIN_PASSWORD")
      });
    }

    if (body.action === "save") {
      if (body.password !== Netlify.env.get("ADMIN_PASSWORD")) {
        return Response.json({ error: "Неверный пароль" }, { status: 401 });
      }

      await store.setJSON("overrides", body.schedule);
      return Response.json({ ok: true });
    }
  }

  try {
    const response = await fetch(SOURCE);
    if (!response.ok) throw new Error("Не удалось получить расписание");

    const html = await response.text();
    const $ = cheerio.load(html);

    const days = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница"];
    const schedule = {};

    $("table tr").each((_, tr) => {
      const cells = $(tr).find("th, td").map((_, td) =>
        $(td).text().trim().replace(/\s+/g, " ")
      ).get();

      if (cells.length >= 2) {
        const day = days.find(d =>
          cells.some(c => c.toLowerCase().includes(d.toLowerCase()))
        );

        if (day) schedule[day] = cells.slice(1);
      }
    });

    const overrides = await store.get("overrides", { type: "json" });

    return Response.json({
      schedule: overrides || schedule,
      updated: new Date().toISOString()
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
};

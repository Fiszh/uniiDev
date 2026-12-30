// wrapped.ts
import { db } from "./chatStatsQueries"; // your readonly Database

const statsCategories = [
  "message_count_online",
  "message_count_offline",
  "top_linkers",
  "top_emoters",
  "at_streamer",
];

const MSGS = "message_count_online + message_count_offline";

const leaderboardExpr: Record<string, string> = {
  message_count_overall: MSGS,
  ...Object.fromEntries(statsCategories.map((k) => [k, k])),
};

type Row = Record<string, any>;

const range = (year: number) => ({
  from: `${year}-01-01`,
  to: `${year + 1}-01-01`,
  prevFrom: `${year - 1}-01-01`,
});

const fillMonths = (year: number, rows: Row[], empty: Row = { total: 0 }) =>
  Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}`;
    return rows.find((r) => r.month === month) ?? { month, ...empty };
  });

const fillWeekdays = (rows: Row[]) =>
  Array.from({ length: 7 }, (_, i) => ({
    weekday: i, // 0 = Sunday
    total: rows.find((r) => r.weekday === i)?.total ?? 0,
  }));

const peak = <T extends { total: number }>(arr: T[]) =>
  arr.reduce((a, b) => (b.total > a.total ? b : a));

/* ───────────────────────── USER (all channels) ───────────────────────── */

const U = {
  summary: db.prepare(`
        WITH agg AS (
            SELECT user_id,
                SUM(message_count_online)  AS online,
                SUM(message_count_offline) AS offline,
                SUM(${MSGS})               AS total,
                SUM(top_linkers)           AS links,
                SUM(top_emoters)           AS emotes,
                SUM(at_streamer)           AS at_streamer,
                COUNT(DISTINCT channel_id) AS channels,
                COUNT(DISTINCT day)        AS active_days,
                MIN(day)                   AS first_day,
                MAX(day)                   AS last_day
            FROM users
            WHERE day >= $from AND day < $to
            GROUP BY user_id
        ),
        ranked AS (
            SELECT *,
                RANK() OVER (ORDER BY total DESC)       AS rank_total,
                RANK() OVER (ORDER BY links DESC)       AS rank_links,
                RANK() OVER (ORDER BY emotes DESC)      AS rank_emotes,
                RANK() OVER (ORDER BY at_streamer DESC) AS rank_at_streamer,
                RANK() OVER (ORDER BY active_days DESC) AS rank_active_days,
                RANK() OVER (ORDER BY channels DESC)    AS rank_channels,
                COUNT(*) OVER ()                        AS chatters
            FROM agg
        )
        SELECT r.*, i.username,
            ROUND(100.0 * rank_total / chatters, 2)          AS top_percent,
            ROUND(1.0 * total / active_days, 1)              AS avg_per_active_day,
            ROUND(100.0 * online / NULLIF(total, 0), 1)      AS online_percent,
            ROUND(100.0 * links / NULLIF(total, 0), 1)       AS links_percent,
            ROUND(100.0 * emotes / NULLIF(total, 0), 1)      AS emotes_percent,
            ROUND(100.0 * at_streamer / NULLIF(total, 0), 1) AS at_streamer_percent
        FROM ranked r
        LEFT JOIN usersIndex i USING (user_id)
        WHERE r.user_id = $user
    `),

  channels: db.prepare(`
        WITH my_channels AS (
            SELECT DISTINCT channel_id FROM users
            WHERE user_id = $user AND day >= $from AND day < $to
        ),
        per AS (
            SELECT u.channel_id, u.user_id,
                SUM(u.message_count_online)                           AS online,
                SUM(u.message_count_offline)                          AS offline,
                SUM(u.message_count_online + u.message_count_offline) AS total,
                SUM(u.top_linkers)                                    AS links,
                SUM(u.top_emoters)                                    AS emotes,
                SUM(u.at_streamer)                                    AS at_streamer,
                COUNT(*)                                              AS active_days
            FROM users u
            JOIN my_channels m USING (channel_id)
            WHERE u.day >= $from AND u.day < $to
            GROUP BY u.channel_id, u.user_id
        ),
        ranked AS (
            SELECT *,
                RANK() OVER (PARTITION BY channel_id ORDER BY total DESC) AS channel_rank,
                COUNT(*) OVER (PARTITION BY channel_id)                   AS channel_chatters
            FROM per
        )
        SELECT r.channel_id, ci.username AS channel, r.total, r.online, r.offline,
               r.links, r.emotes, r.at_streamer, r.active_days,
               r.channel_rank, r.channel_chatters
        FROM ranked r
        LEFT JOIN channelsIndex ci USING (channel_id)
        WHERE r.user_id = $user
        ORDER BY r.total DESC
        LIMIT 10
    `),

  byMonth: db.prepare(`
        SELECT substr(day, 1, 7) AS month, SUM(${MSGS}) AS total
        FROM users
        WHERE user_id = $user AND day >= $from AND day < $to
        GROUP BY month
    `),

  byWeekday: db.prepare(`
        SELECT CAST(strftime('%w', day) AS INTEGER) AS weekday, SUM(${MSGS}) AS total
        FROM users
        WHERE user_id = $user AND day >= $from AND day < $to
        GROUP BY weekday
    `),

  topDays: db.prepare(`
        SELECT day, SUM(${MSGS}) AS total, COUNT(DISTINCT channel_id) AS channels
        FROM users
        WHERE user_id = $user AND day >= $from AND day < $to
        GROUP BY day
        ORDER BY total DESC
        LIMIT 5
    `),

  longestStreak: db.prepare(`
        WITH d AS (
            SELECT day,
                   CAST(julianday(day) AS INTEGER) - ROW_NUMBER() OVER (ORDER BY day) AS grp
            FROM (
                SELECT DISTINCT day FROM users
                WHERE user_id = $user AND day >= $from AND day < $to
            )
        )
        SELECT MIN(day) AS start_day, MAX(day) AS end_day, COUNT(*) AS days
        FROM d
        GROUP BY grp
        ORDER BY days DESC, start_day
        LIMIT 1
    `),

  history: db.prepare(`
        SELECT
            SUM(${MSGS}) AS all_time,
            SUM(CASE WHEN day >= $prevFrom AND day < $from THEN ${MSGS} ELSE 0 END) AS prev_year,
            MIN(day) AS first_ever_day
        FROM users
        WHERE user_id = $user
    `),
};

export function getUserWrapped(userId: number, year: number) {
  const { from, to, prevFrom } = range(year);
  const p = { user: userId, from, to };

  const summary = U.summary.get(p) as Row | null;
  if (!summary) return null; // no messages that year

  const months = fillMonths(year, U.byMonth.all(p) as Row[]);
  const weekdays = fillWeekdays(U.byWeekday.all(p) as Row[]);
  const channels = U.channels.all(p) as Row[];
  const history = U.history.get({ user: userId, from, prevFrom }) as Row;

  return {
    year,
    ...summary,
    activity_percent: Math.round((summary.active_days / 365) * 100),
    top_channel: channels[0] ?? null,
    top_channel_share_percent: channels[0]
      ? Math.round((channels[0].total / summary.total) * 100)
      : 0,
    channels,
    peak_month: peak(months),
    peak_weekday: peak(weekdays),
    months,
    weekdays,
    top_days: U.topDays.all(p),
    longest_streak: U.longestStreak.get(p),
    all_time: history.all_time,
    prev_year: history.prev_year,
    growth_percent:
      history.prev_year > 0
        ? Math.round(
            ((summary.total - history.prev_year) / history.prev_year) * 100
          )
        : null,
    first_ever_day: history.first_ever_day,
  };
}

/* ───────────────────────── CHANNEL (just that channel) ───────────────────────── */

const C = {
  info: db.prepare(`
        SELECT
            (SELECT username FROM channelsIndex WHERE channel_id = $channel) AS username,
            (SELECT COALESCE(SUM(new_chatters), 0) FROM channels
              WHERE channel_id = $channel AND day >= $from AND day < $to)   AS new_chatters
    `),

  summary: db.prepare(`
        SELECT
            SUM(message_count_online)  AS online,
            SUM(message_count_offline) AS offline,
            SUM(${MSGS})               AS total,
            SUM(top_linkers)           AS links,
            SUM(top_emoters)           AS emotes,
            SUM(at_streamer)           AS at_streamer,
            COUNT(DISTINCT user_id)    AS chatters,
            COUNT(DISTINCT day)        AS active_days,
            ROUND(1.0 * SUM(${MSGS}) / NULLIF(COUNT(DISTINCT user_id), 0), 1)       AS avg_per_chatter,
            ROUND(100.0 * SUM(message_count_online) / NULLIF(SUM(${MSGS}), 0), 1)   AS online_percent
        FROM users
        WHERE channel_id = $channel AND day >= $from AND day < $to
    `),

  byMonth: db.prepare(`
        WITH m AS (
            SELECT substr(day, 1, 7)       AS month,
                   SUM(${MSGS})            AS total,
                   COUNT(DISTINCT user_id) AS chatters
            FROM users
            WHERE channel_id = $channel AND day >= $from AND day < $to
            GROUP BY month
        ),
        n AS (
            SELECT substr(day, 1, 7) AS month, SUM(new_chatters) AS new_chatters
            FROM channels
            WHERE channel_id = $channel AND day >= $from AND day < $to
            GROUP BY month
        )
        SELECT m.month, m.total, m.chatters, COALESCE(n.new_chatters, 0) AS new_chatters
        FROM m LEFT JOIN n USING (month)
    `),

  byWeekday: db.prepare(`
        SELECT CAST(strftime('%w', day) AS INTEGER) AS weekday, SUM(${MSGS}) AS total
        FROM users
        WHERE channel_id = $channel AND day >= $from AND day < $to
        GROUP BY weekday
    `),

  topDays: db.prepare(`
        SELECT day, SUM(${MSGS}) AS total, COUNT(DISTINCT user_id) AS chatters,
               SUM(message_count_online) AS online
        FROM users
        WHERE channel_id = $channel AND day >= $from AND day < $to
        GROUP BY day
        ORDER BY total DESC
        LIMIT 5
    `),

  yearOverYear: db.prepare(`
        WITH cur AS (
            SELECT DISTINCT user_id FROM users
            WHERE channel_id = $channel AND day >= $from AND day < $to
        ),
        prev AS (
            SELECT DISTINCT user_id FROM users
            WHERE channel_id = $channel AND day >= $prevFrom AND day < $from
        )
        SELECT
            (SELECT COALESCE(SUM(${MSGS}), 0) FROM users
              WHERE channel_id = $channel AND day >= $prevFrom AND day < $from)       AS prev_total,
            (SELECT COUNT(*) FROM prev)                                                AS prev_chatters,
            (SELECT COUNT(*) FROM cur WHERE user_id IN (SELECT user_id FROM prev))     AS returning_chatters
    `),

  emoteTotals: db.prepare(`
        SELECT type, SUM(uses) AS uses, COUNT(DISTINCT emote_id) AS unique_emotes
        FROM emotes
        WHERE channel_id = $channel AND day >= $from AND day < $to
        GROUP BY type
    `),

  topEmotes: db.prepare(`
        WITH e AS (
            SELECT emote_id, type, SUM(uses) AS uses
            FROM emotes
            WHERE channel_id = $channel AND day >= $from AND day < $to
            GROUP BY emote_id, type
        ),
        r AS (
            SELECT e.*, ix.name,
                   ROW_NUMBER() OVER (PARTITION BY e.type ORDER BY e.uses DESC) AS n
            FROM e
            LEFT JOIN emotesIndex ix
                   ON ix.channel_id = $channel AND ix.emote_id = e.emote_id AND ix.type = e.type
        )
        SELECT type, emote_id, name, uses FROM r WHERE n <= 10 ORDER BY type, uses DESC
    `),

  topChatters: Object.fromEntries(
    Object.entries(leaderboardExpr).map(([name, expr]) => [
      name,
      db.prepare(`
                SELECT u.user_id, i.username, SUM(u.${expr}) AS value
                FROM users u
                LEFT JOIN usersIndex i USING (user_id)
                WHERE u.channel_id = $channel AND u.day >= $from AND u.day < $to
                GROUP BY u.user_id
                HAVING value > 0
                ORDER BY value DESC
                LIMIT $limit
            `),
    ])
  ),
};

export function getChannelWrapped(
  channelId: number | string,
  year: number,
  limit = 10
) {
  const { from, to, prevFrom } = range(year);
  const channel = String(channelId);
  const p = { channel, from, to };

  const summary = C.summary.get(p) as Row;
  if (!summary?.total) return null; // no chat that year

  const months = fillMonths(year, C.byMonth.all(p) as Row[], {
    total: 0,
    chatters: 0,
    new_chatters: 0,
  });
  const weekdays = fillWeekdays(C.byWeekday.all(p) as Row[]);
  const yoy = C.yearOverYear.get({ ...p, prevFrom }) as Row;

  return {
    year,
    ...(C.info.get(p) as Row),
    ...summary,
    prev_total: yoy.prev_total,
    prev_chatters: yoy.prev_chatters,
    returning_chatters: yoy.returning_chatters,
    growth_percent:
      yoy.prev_total > 0
        ? Math.round(((summary.total - yoy.prev_total) / yoy.prev_total) * 100)
        : null,
    months,
    weekdays,
    peak_month: peak(months),
    peak_weekday: peak(weekdays),
    top_days: C.topDays.all(p),
    emote_totals: C.emoteTotals.all(p),
    top_emotes: C.topEmotes.all(p),
    top_chatters: Object.fromEntries(
      Object.entries(C.topChatters).map(([name, stmt]) => [
        name,
        stmt.all({ ...p, limit }),
      ])
    ),
  };
}

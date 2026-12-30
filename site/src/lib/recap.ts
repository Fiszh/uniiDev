export type RecapType = "user" | "channel";

type Row = Record<string, unknown>;

export type Slide = {
  kind: "intro" | "stat" | "chart" | "list" | "quiz" | "stats" | "end";
  label: string;
  title: string;
  value?: string;
  detail?: string;
  image?: string;
  items?: { label: string; value: number; image?: string }[];
  stats?: { label: string; value: string }[];
};

export type Recap = {
  year: number;
  name: string;
  type: RecapType;
  partial: boolean;
  slides: Slide[];
  highlights: { label: string; value: string; image?: string }[];
};

const row = (value: unknown): Row =>
  value && typeof value == "object" && !Array.isArray(value)
    ? (value as Row)
    : {};

const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.map(row) : [];

const number = (value: unknown): number | undefined =>
  typeof value == "number" && Number.isFinite(value) ? value : undefined;

const text = (value: unknown): string | undefined =>
  typeof value == "string" && value.trim() ? value.trim() : undefined;

export const formatNumber = (value: number) =>
  new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(value);

export const emoteUrl = (
  type: string | undefined,
  id: string | undefined,
  size: "1" | "4" = "4",
) => {
  if (!id) return undefined;
  const provider = type?.trim().toUpperCase();
  const encodedId = encodeURIComponent(id);
  switch (provider) {
    case "7TV":
      return `https://cdn.7tv.app/emote/${encodedId}/${size}x.webp`;
    case "TTV":
      return `https://static-cdn.jtvnw.net/emoticons/v2/${encodedId}/default/dark/${size}.0`;
    case "FFZ":
      return `https://cdn.frankerfacez.com/emote/${encodedId}/${size}`;
    case "BTTV":
      return `https://cdn.betterttv.net/emote/${encodedId}/${size}x.webp`;
    default:
      return undefined;
  }
};

const monthName = (value: string) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return value;
  return new Intl.DateTimeFormat("en", {
    month: "long",
    timeZone: "UTC",
  }).format(new Date(value + "-01T00:00:00Z"));
};

const dayName = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value + "T00:00:00Z");
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
};

export function buildRecap(input: unknown, type: RecapType): Recap | null {
  const data = row(input);
  const year = number(data.year);
  const total = number(data.total);

  // The route returns null when there is no activity. Incomplete responses
  // can still be displayed if they contain usable statistics.
  if (
    !year ||
    (total == null &&
      ![data.active_days, data.online, data.offline, data.chatters].some(
        (v) => (number(v) ?? 0) > 0,
      ))
  )
    return null;
  if (total != null && total <= 0) return null;

  const name = text(data.username) ?? (type == "user" ? "Viewer" : "Streamer");
  const weekdayName = (value: unknown) => {
    const names = [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];
    const index = number(value);
    return index != null && index >= 0 && index < names.length
      ? names[index]
      : undefined;
  };
  const percent = (value: unknown) => {
    const n = number(value);
    return n != null ? formatNumber(n) + "%" : undefined;
  };
  const slides: Slide[] = [
    {
      kind: "intro",
      label: type == "user" ? "Viewer recap" : "Streamer recap",
      title: name,
      value: String(year),
      detail: type == "user" ? "Your year in chat" : "Your year as a community",
    },
  ];
  const highlights: Recap["highlights"] = [];

  const addStat = (
    label: string,
    title: string,
    value: number | undefined,
    detail: string,
  ) => {
    if (value == null || value <= 0) return;
    const formatted = formatNumber(value);
    slides.push({ kind: "stat", label, title, value: formatted, detail });
    highlights.push({ label, value: formatted });
  };

  addStat(
    "Messages",
    type == "user" ? "You sent" : "Your community sent",
    total,
    "messages across the year",
  );

  if (type == "user") {
    const channels = rows(data.channels);
    const rank = number(data.rank_total);
    const chatters = number(data.chatters);
    if (rank != null && rank > 0 && chatters != null && chatters > 0) {
      slides.push({
        kind: "stat",
        label: "Chat rank",
        title: "Your message rank",
        value: "#" + formatNumber(rank),
        detail: "among " + formatNumber(chatters) + " chatters",
      });
      highlights.push({ label: "Chat rank", value: "#" + formatNumber(rank) });
    }
    const options = channels
      .map((c) => ({ label: text(c.channel), value: number(c.total) }))
      .filter(
        (c): c is { label: string; value: number } =>
          !!c.label && c.value != null,
      );
    if (
      options.length >= 2 &&
      options[0].value != options[1].value &&
      options[0].label != options[1].label
    ) {
      slides.push({
        kind: "quiz",
        label: "Quick guess",
        title: "Which channel did you chat in most?",
        items: options.slice(0, 2),
      });
    }

    const topChannels = options.slice(0, 5);
    if (topChannels.length) {
      slides.push({
        kind: "list",
        label: "Top channels",
        title: "Your most active channels",
        items: topChannels.map((item, index) => ({
          label: "#" + (index + 1) + " " + item.label,
          value: item.value,
        })),
        detail: "Messages",
      });
      highlights.push({
        label: "Top channel",
        value: topChannels[0].label,
      });
    }

    const emotes = number(data.emotes);
    if (emotes != null) {
      const emoteDetails = [
        percent(data.emotes_percent),
        number(data.rank_emotes) != null
          ? "ranked #" + formatNumber(Number(data.rank_emotes))
          : undefined,
      ].filter((detail): detail is string => !!detail);
      slides.push({
        kind: "stat",
        label: "Emotes",
        title: "Your messages with emotes",
        value: formatNumber(emotes),
        detail: emoteDetails.length
          ? emoteDetails.join(" · ")
          : "emote messages",
      });
      if (emotes > 0)
        highlights.push({
          label: "Emote messages",
          value: formatNumber(emotes),
        });
    }

    const channelEmotes = channels
      .map((item) => ({
        label: text(item.channel),
        value: number(item.emotes),
      }))
      .filter(
        (item): item is { label: string; value: number } =>
          !!item.label && item.value != null,
      );
    if (channelEmotes.some((item) => item.value > 0)) {
      slides.push({
        kind: "list",
        label: "Emotes by channel",
        title: "Where you used emotes",
        items: channelEmotes,
        detail: "emote messages",
      });
    }

    const streak = row(data.longest_streak);
    addStat(
      "Longest streak",
      "Your longest streak",
      number(streak.days),
      "consecutive active days",
    );

    addStat(
      "Average per active day",
      "Your daily pace",
      number(data.avg_per_active_day),
      "messages per active day",
    );
    const topPercent = number(data.top_percent);
    if (topPercent != null && topPercent > 0) {
      const topPercentLabel =
        topPercent < 1 ? "<1%" : "Top " + formatNumber(topPercent) + "%";
      slides.push({
        kind: "stat",
        label: "Top percentage",
        title: "You were near the top",
        value: topPercentLabel,
        detail:
          chatters != null && chatters > 0
            ? "of " + formatNumber(chatters) + " chatters"
            : "of the chatters",
      });
      highlights.push({ label: "Top percentage", value: topPercentLabel });
    }

    const rankItems: [string, number][] = [];
    [
      ["Link rank", number(data.rank_links)],
      ["Emote rank", number(data.rank_emotes)],
      ["Mention rank", number(data.rank_at_streamer)],
      ["Active-day rank", number(data.rank_active_days)],
      ["Channel rank", number(data.rank_channels)],
    ].forEach(([label, value]) => {
      if (typeof label == "string" && typeof value == "number" && value > 0)
        rankItems.push([label, value]);
    });
    if (rankItems.length) {
      slides.push({
        kind: "list",
        label: "Your ranks",
        title: "How you ranked",
        items: rankItems.map(([label, value]) => ({ label, value })),
        detail: "Global rank",
      });
    }
  } else {
    addStat(
      "Chatters",
      "You welcomed",
      number(data.chatters),
      "unique chatters",
    );
    addStat(
      "New chatters",
      "New faces arrived",
      number(data.new_chatters),
      "new chatters",
    );
    addStat(
      "Returning chatters",
      "They came back",
      number(data.returning_chatters),
      "chatters also active last year",
    );

    const emotes = rows(data.top_emotes)
      .map((e) => ({
        label: text(e.name),
        value: number(e.uses),
        type: text(e.type),
        id: text(e.emote_id),
      }))
      .filter(
        (e): e is {
          label: string;
          value: number;
          type: string | undefined;
          id: string | undefined;
        } =>
          !!e.label && e.value != null,
      )
      .sort((a, b) => b.value - a.value);
    if (emotes.length) {
      slides.push({
        kind: "stat",
        label: "Top emote",
        title: "Your community used",
        value: emotes[0].label,
        detail: formatNumber(emotes[0].value) + " uses",
        image: emoteUrl(emotes[0].type, emotes[0].id),
      });
      if (emotes.length > 1) {
        slides.push({
          kind: "list",
          label: "Top 5 emotes",
          title: "The community's most-used emotes",
          items: emotes.slice(0, 5).map((emote, index) => ({
            label: "#" + (index + 1) + " " + emote.label,
            value: emote.value,
            image: emoteUrl(emote.type, emote.id, "1"),
          })),
          detail: "Uses",
        });
      }
      highlights.push({
        label: "Top emote",
        value: emotes[0].label,
        image: emoteUrl(emotes[0].type, emotes[0].id),
      });
    }

    const chatters = rows(row(data.top_chatters).message_count_overall)
      .map((c) => ({ label: text(c.username), value: number(c.value) }))
      .filter(
        (c): c is { label: string; value: number } =>
          !!c.label && c.value != null,
      );
    if (
      chatters.length >= 2 &&
      chatters[0].value != chatters[1].value &&
      chatters[0].label != chatters[1].label
    ) {
      slides.push({
        kind: "quiz",
        label: "Quiz",
        title: "Who sent more messages?",
        items: chatters.slice(0, 2),
      });
      if (chatters.length > 2) {
        slides.push({
          kind: "list",
          label: "Top chatters",
          title: "The community's top chatters",
          items: chatters.slice(0, 5).map((chatter, index) => ({
            label: "#" + (index + 1) + " " + chatter.label,
            value: chatter.value,
          })),
          detail: "Messages",
        });
      }
    }

    addStat(
      "Average per chatter",
      "Messages per chatter",
      number(data.avg_per_chatter),
      "messages on average",
    );
    addStat(
      "Growth",
      "Your community grew",
      number(data.growth_percent) != null
        ? Math.abs(Number(number(data.growth_percent)))
        : undefined,
      number(data.growth_percent) != null &&
        Number(number(data.growth_percent)) < 0
        ? "percent below last year"
        : "percent versus last year",
    );

    const emoteTotals = rows(data.emote_totals);
    if (emoteTotals.length) {
      slides.push({
        kind: "list",
        label: "Emote types",
        title: "The emotes used",
        items: emoteTotals
          .map((e) => ({
            label: text(e.type) ?? "Unknown",
            value: number(e.uses),
          }))
          .filter(
            (e): e is { label: string; value: number } => e.value != null,
          ),
        detail: "Uses",
      });
    }
  }

  addStat(
    "Active days",
    type == "user" ? "You showed up for" : "Your community was active for",
    number(data.active_days),
    type == "user" ? "days of chat" : "days across the year",
  );

  const months = rows(data.months)
    .map((m) => ({ label: text(m.month), value: number(m.total) }))
    .filter(
      (m): m is { label: string; value: number } =>
        !!m.label && m.value != null,
    );
  if (months.some((m) => m.value > 0)) {
    slides.push({
      kind: "chart",
      label: "Monthly activity",
      title:
        type == "user"
          ? "Your year in messages"
          : "Your community's year in messages",
      items: months.map((m) => ({
        ...m,
        label: monthName(m.label).slice(0, 3),
      })),
      detail: (() => {
        const peak = row(data.peak_month);
        const month = text(peak.month);
        const count = number(peak.total);
        return month && count != null
          ? monthName(month) + " led with " + formatNumber(count) + " messages."
          : undefined;
      })(),
    });
  }

  const days = rows(data.top_days)
    .map((d) => ({ label: text(d.day), value: number(d.total) }))
    .filter(
      (d): d is { label: string; value: number } =>
        !!d.label && d.value != null && d.value > 0,
    );
  if (days.length) {
    slides.push({
      kind: "list",
      label: "Busiest days",
      title: "The days that stood out",
      items: days.map((d) => ({ ...d, label: dayName(d.label) })),
      detail: "Messages",
    });
  }

  if (total != null && total > 0) {
    const online = number(data.online);
    const offline = number(data.offline);
    if (online != null && offline != null) {
      slides.push({
        kind: "list",
        label: "Live and offline",
        title: "When chat happened",
        items: [
          { label: "Online", value: online },
          { label: "Offline", value: offline },
        ],
        detail: "Messages",
      });
    }
  }

  const peakWeekday = row(data.peak_weekday);
  const weekday = weekdayName(peakWeekday.weekday);
  if (weekday) {
    slides.push({
      kind: "stat",
      label: "Peak weekday",
      title: "The busiest day of the week",
      value: weekday,
      detail:
        number(peakWeekday.total) != null
          ? formatNumber(Number(number(peakWeekday.total))) + " messages"
          : "Most active weekday",
    });
  }

  const allStats: { label: string; value: string }[] = [];
  const addSearchStat = (label: string, value: unknown) => {
    if (typeof value == "number" && Number.isFinite(value))
      allStats.push({ label, value: formatNumber(value) });
    else if (typeof value == "string" && value.trim())
      allStats.push({ label, value: value.trim() });
  };

  addSearchStat(
    "Year",
    text(data.year) ??
      (number(data.year) != null ? String(data.year) : undefined),
  );
  addSearchStat(type == "user" ? "Username" : "Channel", data.username);
  addSearchStat("Total messages", data.total);
  addSearchStat("Online messages", data.online);
  addSearchStat("Offline messages", data.offline);
  addSearchStat("Active days", data.active_days);
  addSearchStat("Activity percent", percent(data.activity_percent));
  addSearchStat(
    "Channel count",
    data.channels instanceof Array ? data.channels.length : data.channels,
  );
  addSearchStat("Chatters", data.chatters);
  addSearchStat("Online percent", percent(data.online_percent));
  addSearchStat("Average per active day", data.avg_per_active_day);
  addSearchStat("Average per chatter", data.avg_per_chatter);
  addSearchStat("Top percentage", percent(data.top_percent));
  addSearchStat("Top channel share", percent(data.top_channel_share_percent));
  addSearchStat("Chat rank", data.rank_total);
  addSearchStat("Link rank", data.rank_links);
  addSearchStat("Emote rank", data.rank_emotes);
  addSearchStat("Streamer mention rank", data.rank_at_streamer);
  addSearchStat("Active-day rank", data.rank_active_days);
  addSearchStat("Channel count rank", data.rank_channels);
  addSearchStat("Links", data.links);
  addSearchStat("Links percent", percent(data.links_percent));
  addSearchStat("Emotes", data.emotes);
  addSearchStat("Emotes percent", percent(data.emotes_percent));
  addSearchStat("Streamer mentions", data.at_streamer);
  addSearchStat("Streamer mentions percent", percent(data.at_streamer_percent));
  addSearchStat("New chatters", data.new_chatters);
  addSearchStat("Returning chatters", data.returning_chatters);
  addSearchStat("Previous year chatters", data.prev_chatters);
  addSearchStat("Previous year messages", data.prev_total);
  addSearchStat("Growth percent", percent(data.growth_percent));
  addSearchStat("All-time messages", data.all_time);
  addSearchStat("Previous year messages (history)", data.prev_year);
  addSearchStat("First active day", data.first_day);
  addSearchStat("Last active day", data.last_day);
  addSearchStat("First ever day", data.first_ever_day);
  addSearchStat("Longest streak", number(row(data.longest_streak).days));
  addSearchStat(
    "Longest streak start",
    text(row(data.longest_streak).start_day),
  );
  addSearchStat("Longest streak end", text(row(data.longest_streak).end_day));

  rows(data.channels).forEach((channel, i) => {
    addSearchStat("Channel " + (i + 1), text(channel.channel));
    addSearchStat("Channel " + (i + 1) + " messages", channel.total);
    addSearchStat("Channel " + (i + 1) + " active days", channel.active_days);
    addSearchStat("Channel " + (i + 1) + " rank", channel.channel_rank);
    addSearchStat("Channel " + (i + 1) + " chatters", channel.channel_chatters);
    addSearchStat("Channel " + (i + 1) + " online messages", channel.online);
    addSearchStat("Channel " + (i + 1) + " offline messages", channel.offline);
    addSearchStat("Channel " + (i + 1) + " links", channel.links);
    addSearchStat("Channel " + (i + 1) + " emote messages", channel.emotes);
    addSearchStat(
      "Channel " + (i + 1) + " streamer mentions",
      channel.at_streamer,
    );
  });
  rows(data.months).forEach((month) => {
    const name = text(month.month);
    if (!name) return;
    addSearchStat(monthName(name) + " messages", month.total);
    addSearchStat(monthName(name) + " chatters", month.chatters);
    addSearchStat(monthName(name) + " new chatters", month.new_chatters);
  });
  rows(data.weekdays).forEach((day) => {
    const name = weekdayName(day.weekday);
    if (name) addSearchStat(name + " messages", day.total);
  });
  rows(data.top_days).forEach((day, i) => {
    const name = text(day.day);
    if (!name) return;
    addSearchStat("Top day " + (i + 1), dayName(name));
    addSearchStat("Top day " + (i + 1) + " messages", day.total);
    addSearchStat("Top day " + (i + 1) + " chatters", day.chatters);
    addSearchStat("Top day " + (i + 1) + " channels", day.channels);
    addSearchStat("Top day " + (i + 1) + " online messages", day.online);
  });
  rows(data.top_emotes).forEach((emote, i) => {
    addSearchStat("Emote " + (i + 1), text(emote.name) ?? "Unknown");
    addSearchStat("Emote " + (i + 1) + " uses", emote.uses);
    addSearchStat("Emote " + (i + 1) + " type", emote.type);
  });
  rows(data.emote_totals).forEach((emote) => {
    addSearchStat(
      "Emote type " + (text(emote.type) ?? "unknown") + " uses",
      emote.uses,
    );
    addSearchStat(
      "Emote type " + (text(emote.type) ?? "unknown") + " unique",
      emote.unique_emotes,
    );
  });

  const topChatters = row(data.top_chatters);
  Object.entries(topChatters).forEach(([category, value]) => {
    rows(value).forEach((chatter, i) => {
      addSearchStat(
        category.replace(/_/g, " ") + " #" + (i + 1),
        text(chatter.username) ?? "Unknown",
      );
      addSearchStat(
        category.replace(/_/g, " ") + " #" + (i + 1) + " value",
        chatter.value,
      );
    });
  });

  slides.push({
    kind: "end",
    label: "Your recap",
    title: "Keep the memories",
    detail: "Save your recap as an image.",
    stats: allStats.length ? allStats : undefined,
  });

  const partial =
    !text(data.username) ||
    total == null ||
    number(data.active_days) == null ||
    !Array.isArray(data.months);
  return { year, name, type, partial, slides, highlights };
}

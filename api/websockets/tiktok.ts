import router from "$lib/routerV2";
import crypto from "crypto";

import { TikTokLiveConnection, WebcastEvent } from "tiktok-live-connector";

import pkg from "../package.json";
import { sendAPILog } from "$lib/APILog";

const RequestRouter = new router("tiktok");

interface WSInfo {
  id: string;
  version: string;
}

interface WSListener {
  ws: WebSocket;
  id: string;
}

interface Listener {
  livechat: any;
  websockets: WSListener[];
}

interface Connected {
  channel: string;
  ids: string[];
}

let listeners: Record<string, Listener> = {};
let connected: Record<string, Connected> = {};

async function addListener(...args: Parameters<typeof createListener>) {
  const [channel_id, ws_info, ws] = args;

  if (!listeners[channel_id]) await createListener(...args);

  listeners[channel_id] = {
    ...(listeners[channel_id] as Listener),
    websockets: [
      ...((listeners[channel_id] as Listener)["websockets"] as WSListener[]),
      { ...ws_info, ws },
    ],
  };
}

async function removeListener(ws_id: string) {
  const listener = Object.entries(listeners).find(([, l]) =>
    l.websockets.some((w) => w.id === ws_id)
  );

  if (!listener) return;

  const [channel_id] = listener;

  if (!listeners[channel_id]) return;

  listeners[channel_id]["websockets"] = listeners[channel_id][
    "websockets"
  ].filter((l) => l.id != ws_id);

  if (!listeners[channel_id]["websockets"].length) {
    listeners[channel_id]["livechat"].stop();

    delete listeners[channel_id];
  }
}

const broadcast = (channel_name: string, type: string) => (data: unknown) => {
  const sockets = listeners[channel_name]?.websockets;
  if (!sockets) return;

  const payload = JSON.stringify({ type, data });
  for (const listener of sockets) listener.ws.send(payload);
};

async function createListener(
  channel_name: string,
  ws_info: WSInfo,
  ws: WebSocket
) {
  const livechat = new TikTokLiveConnection(channel_name, {});

  livechat
    .connect()
    .then((state) => {
      console.info(`Connected to roomId ${state.roomId}`);

      ws.send(
        JSON.stringify({
          message: `Connected to roomId ${state.roomId}`,
          ...ws_info,
        })
      );
    })
    .catch((err) => {
      console.error("Failed to connect", err);

      ws.send(JSON.stringify({ error: "Failed to connect", ...ws_info }));
      return false;
    });

  listeners[channel_name] = {
    livechat,
    websockets: [],
  };

  livechat.on(WebcastEvent.CHAT, broadcast(channel_name, "chat"));
  livechat.on(WebcastEvent.GIFT, broadcast(channel_name, "gift"));
}

RequestRouter.add("ws", "/", async (req, res, ws) => {
  if (!ws) return res.status(500).send();

  const ws_id = crypto.randomUUID();

  const ws_info: WSInfo = {
    id: ws_id,
    version: pkg["version"],
  };

  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer") ?? origin ?? "none";
  const rayId = req.headers.get("cf-ray");

  ws.addEventListener("message", async (ev) => {
    const data = RequestRouter.sanitizeObject(JSON.parse(ev.data)) as Record<
      string,
      any
    >;

    if (typeof data != "object" || "op" in data == false) {
      ws.send(JSON.stringify({ error: "invalid message", ...ws_info }));
      return ws.close();
    }

    switch (data["op"]) {
      case "subscribe":
        addListener(data["channel"], ws_info, ws)
          .catch((err) => {
            console.error("subscribe failed", err);
            ws.send(JSON.stringify({ error: "subscribe failed", ...ws_info }));
          })
          .then(() => {
            const webhookMessage = [
              {
                name: "WebSocket ID",
                value: ws_id,
              },
              {
                name: "Channel ID",
                value: `[${data["channel"]}](https://www.tiktok.com/@${data["channel"]})`,
              },
            ];

            sendAPILog("TikTok WebSocket", webhookMessage);
          });

        break;
      default:
        ws.send(JSON.stringify({ error: "invalid message", ...ws_info }));

        return ws.close();
    }
  });

  ws.addEventListener("close", () => removeListener(ws_id));

  ws.send(JSON.stringify({ type: "welcome", ...ws_info }));

  setTimeout(() => ws.close(), 3600000);

  const webhookMessage = [
    {
      name: "WebSocket ID",
      value: ws_id,
    },
    {
      name: "Refer",
      value: referer,
    },
    {
      name: "Ray id",
      value: rayId,
    },
  ];

  sendAPILog("New TikTok WebSocket", webhookMessage);
});

export default RequestRouter;

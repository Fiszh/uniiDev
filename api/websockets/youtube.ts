import router from "$lib/routerV2";
import crypto from "crypto";

import { Innertube, Log } from "youtubei.js";

import pkg from "../package.json";
import { sendAPILog } from "$lib/APILog";

const yt = await Innertube.create();

//Log.setLevel(Log.Level.ERROR);

const RequestRouter = new router("youtube");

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
  reconnectTimer?: ReturnType<typeof setTimeout>;
  reconnectAttempts: number;
}

interface Connected {
  channel: string;
  ids: string[];
}

let listeners: Record<string, Listener> = {};
let connected: Record<string, Connected> = {};

async function addListener(...args: Parameters<typeof createListener>) {
  const [channel_id, ws_info, ws] = args;

  if (!listeners[channel_id]) return createListener(...args);

  listeners[channel_id].websockets.push({ ...ws_info, ws });
}

async function removeListener(ws_id: string) {
  const listener = Object.entries(listeners).find(([, l]) =>
    l.websockets.some((w) => w.id === ws_id)
  );

  if (!listener) return;

  const [channel_id, channelListener] = listener;

  if (!listeners[channel_id]) return;

  channelListener.websockets = channelListener.websockets.filter(
    (l) => l.id != ws_id
  );

  if (!channelListener.websockets.length) {
    delete listeners[channel_id];
    clearTimeout(channelListener.reconnectTimer);
    channelListener.livechat?.stop();
  }
}

function createListener(channel_id: string, ws_info: WSInfo, ws: WebSocket) {
  const listener: Listener = {
    livechat: null,
    websockets: [{ ...ws_info, ws }],
    reconnectAttempts: 0,
  };
  listeners[channel_id] = listener;

  const scheduleReconnect = () => {
    if (
      listeners[channel_id] !== listener ||
      !listener.websockets.length ||
      listener.reconnectTimer
    )
      return;

    const delay = Math.min(5000 * 2 ** listener.reconnectAttempts, 60000);
    listener.reconnectAttempts++;
    listener.reconnectTimer = setTimeout(() => {
      listener.reconnectTimer = undefined;
      void startLiveChat();
    }, delay);
  };

  const startLiveChat = async () => {
    try {
      const channel = await yt.getChannel(channel_id);
      const liveTab = await channel.getLiveStreams();

      if (!liveTab.videos[0] || !("content_id" in liveTab.videos[0])) {
        console.log("no live video found");
        ws.send(JSON.stringify({ error: "channel not live", ...ws_info }));
        return scheduleReconnect();
      }

      const info = await yt.getInfo(liveTab.videos[0].content_id);
      if (listeners[channel_id] !== listener || !listener.websockets.length)
        return;

      const livechat = info.getLiveChat();
      listener.livechat = livechat;
      listener.reconnectAttempts = 0;

      livechat.on("chat-update", (action) => {
        if (listeners[channel_id] === listener) {
          for (const subscribed of listener.websockets) {
            subscribed.ws.send(JSON.stringify(action));
          }
        }
      });
      livechat.on("error", (err) => console.log("livechat error", err));
      livechat.on("start", () => console.log("livechat started"));
      livechat.on("end", () => {
        console.log("livechat ended; reconnecting");
        scheduleReconnect();
      });
      livechat.start();
    } catch (err) {
      console.error("Failed to start YouTube livechat", err);
      ws.send(JSON.stringify({ error: "Failed to connect", ...ws_info }));
      scheduleReconnect();
    }
  };

  void startLiveChat();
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
  //const reqIP = req.headers.get("x-forwarded-for") as string;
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
        // if (
        //   !reqIP ||
        //   (connected[reqIP] && connected[reqIP]["channel"] != data["channel"])
        // ) {
        //   ws.send(JSON.stringify({ error: "subscribe failed, one channel per IP", ...ws_info }));
        //   return ws.close();
        // }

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
                value: `[${data["channel"]}](https://www.youtube.com/channel/${data["channel"]})`,
              },
            ];

            sendAPILog("YouTube WebSocket", webhookMessage);
          });

        // connected[reqIP] = {
        //   channel: data["channel"],
        //   ids:
        //     reqIP in connected ? [...connected[reqIP]!["ids"], ws_id] : [ws_id],
        // };

        break;
      default:
        ws.send(JSON.stringify({ error: "invalid message", ...ws_info }));

        return ws.close();
    }
  });

  ws.addEventListener("close", () => {
    removeListener(ws_id);

    // const connection = connected[reqIP];
    // if (connection) {
    //   connection["ids"] = connection["ids"].filter((c) => c != ws_id);

    //   if (!connection["ids"].length) delete connected[reqIP];
    // }
  });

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

  sendAPILog("New YouTube WebSocket", webhookMessage);
});

export default RequestRouter;

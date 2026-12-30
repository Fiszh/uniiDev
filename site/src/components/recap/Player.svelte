<script lang="ts">
  import {
    ArrowLeft,
    ArrowRight,
    Check,
    Download,
    Pause,
    Play,
    RotateCcw,
    Volume2,
    VolumeX,
    X,
  } from "@lucide/svelte";
  import { onMount } from "svelte";
  import LoginButton from "$components/LoginButton.svelte";
  import Button from "$components/inputs/Button.svelte";
  import Input from "$components/inputs/Input.svelte";
  import { getCookie } from "$lib/cookie";
  import { validateToken } from "$lib/twitch";
  import {
    buildRecap,
    formatNumber,
    type Recap,
    type RecapType,
  } from "$lib/recap";
  import { saveRecap } from "$lib/recap-image";
  import { API_URL, site_title } from "$stores/global";

  let { type, id }: { type: RecapType; id?: string } = $props();

  type Status =
    | "loading"
    | "login"
    | "not-found"
    | "empty"
    | "error"
    | "ready"
    | "playing";
  let status = $state<Status>("loading");
  let recap = $state.raw<Recap | null>(null);
  let index = $state(0);
  let elapsed = $state(0);
  let paused = $state(false);
  let muted = $state(false);
  let musicFailed = $state(false);
  let saving = $state(false);
  let saveMessage = $state("");
  let statsQuery = $state("");
  let answers = $state.raw<Record<number, number>>({});
  let audio: HTMLAudioElement | undefined;
  let musicContext: AudioContext | undefined;
  let musicFilter: BiquadFilterNode | undefined;
  let controller: AbortController | undefined;
  let mounted = false;

  let target = $derived(getCookie("user_id"));

  const slide = $derived(recap?.slides[index]);
  const answer = $derived(answers[index]);
  const waiting = $derived(slide?.kind == "quiz" && answer == null);
  const duration = $derived(slide?.kind == "quiz" ? 3500 : 5500);
  const progress = $derived(Math.min(100, (elapsed / duration) * 100));
  const filteredStats = $derived(
    slide?.kind == "stats" || slide?.kind == "end"
      ? (slide.stats ?? []).filter(
          (stat) =>
            !statsQuery.trim() ||
            stat.label.toLowerCase().includes(statsQuery.toLowerCase()) ||
            stat.value.toLowerCase().includes(statsQuery.toLowerCase()),
        )
      : [],
  );

  async function load() {
    controller?.abort();
    const request = new AbortController();
    controller = request;
    status = "loading";

    try {
      if (
        !target ||
        !/^\d+$/.test(target) ||
        !Number.isSafeInteger(Number(target))
      ) {
        return (status = "not-found");
      }

      const response = await fetch(
        API_URL + "/v4/recap/" + type + "/" + target,
        {
          signal: request.signal,
        },
      );

      if (response.status == 404) return (status = "not-found");
      if (!response.ok) throw new Error("Request failed");

      const data: unknown = await response.json();
      if (request.signal.aborted) return;
      recap = buildRecap(data, type);
      status = recap ? "ready" : "empty";
    } catch {
      if (!request.signal.aborted) status = "error";
    }
  }

  function playMusic() {
    if (!audio || musicFailed || muted || paused || status != "playing") return;
    setMusicMood(slide?.kind == "end");
    if (musicContext?.state == "suspended") {
      void musicContext.resume().catch((error: unknown) => {
        console.error("Could not resume recap audio processing.", error);
      });
    }
    audio.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name == "AbortError") return;
      if (mounted && !paused && !muted && status == "playing")
        musicFailed = true;
    });
  }

  function setMusicMood(soft: boolean) {
    if (audio) audio.volume = soft ? 0.12 : 0.25;
    if (musicFilter && musicContext) {
      musicFilter.frequency.setTargetAtTime(
        soft ? 900 : 20000,
        musicContext.currentTime,
        0.45,
      );
    }
  }

  function start() {
    index = 0;
    elapsed = 0;
    answers = {};
    statsQuery = "";
    paused = false;
    saveMessage = "";
    status = "playing";
    playMusic();
  }

  function togglePause() {
    if (slide?.kind == "end") return;
    paused = !paused;
    if (paused) audio?.pause();
    else playMusic();
  }

  function toggleMute() {
    muted = !muted;
    if (audio) audio.muted = muted;
    if (muted) audio?.pause();
    else playMusic();
  }

  function go(next: number) {
    if (!recap || next < 0 || next >= recap.slides.length) return;
    if (next > index && waiting) return;
    index = next;
    elapsed = 0;
    saveMessage = "";
    if (recap.slides[next].kind == "stats" || recap.slides[next].kind == "end")
      statsQuery = "";
    if (recap.slides[next].kind == "end") {
      setMusicMood(true);
    } else if (!paused && !muted) {
      playMusic();
    }
  }

  function choose(choice: number) {
    if (!waiting || paused) return;
    answers = { ...answers, [index]: choice };
    elapsed = 0;
  }

  function onKeydown(event: KeyboardEvent) {
    if (status != "playing" || event.altKey || event.ctrlKey || event.metaKey)
      return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, select, textarea")) return;
    if (paused) {
      if (event.key == " " && !target?.closest("button, a")) {
        event.preventDefault();
        togglePause();
      }
      return;
    }
    if (event.key == "ArrowLeft" || event.key == "ArrowRight") {
      event.preventDefault();
      go(index + (event.key == "ArrowLeft" ? -1 : 1));
    } else if (event.key == " " && !target?.closest("button, a")) {
      event.preventDefault();
      togglePause();
    }
  }

  async function save() {
    if (!recap || saving) return;
    saving = true;
    saveMessage = "";
    try {
      await saveRecap(recap);
      saveMessage = "Image prepared for download.";
    } catch {
      saveMessage = "Could not save your image. Please try again.";
    } finally {
      saving = false;
    }
  }

  onMount(() => {
    mounted = true;
    site_title.set("Chat Recap");
    audio = new Audio("/DanceFloor.mp3");
    audio.preload = "auto";
    audio.loop = true;
    audio.addEventListener("error", () => (musicFailed = true));
    try {
      musicContext = new AudioContext();
      musicFilter = musicContext.createBiquadFilter();
      musicFilter.type = "lowpass";
      musicFilter.frequency.value = 20000;
      musicContext.createMediaElementSource(audio).connect(musicFilter);
      musicFilter.connect(musicContext.destination);
    } catch (error) {
      console.error("Could not set up recap audio filtering.", error);
      void musicContext?.close();
      musicContext = undefined;
      musicFilter = undefined;
    }

    void load();

    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      const delta = last ? Math.min(now - last, 100) : 0;
      last = now;
      if (status == "playing" && !paused && !waiting && slide?.kind != "end") {
        elapsed += delta;
        if (elapsed >= duration) go(index + 1);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    const visibility = () => {
      if (document.hidden && status == "playing") {
        paused = true;
        audio?.pause();
      }
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      mounted = false;
      controller?.abort();
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", visibility);
      audio?.pause();
      void musicContext?.close();
      musicContext = undefined;
      musicFilter = undefined;
      if (audio) {
        audio.removeAttribute("src");
        audio.load();
      }
      audio = undefined;
    };
  });
</script>

<svelte:window onkeydown={onKeydown} />

{#snippet CloseIcon()}<X size={22} />{/snippet}
{#snippet MuteIcon()}<Volume2 size={21} />{/snippet}
{#snippet MutedIcon()}<VolumeX size={21} />{/snippet}
{#snippet PauseIcon()}<Pause size={20} strokeWidth={1.5} />{/snippet}
{#snippet PlayIcon()}<Play size={20} fill="currentColor" />{/snippet}

<div class="recap" class:playing={status == "playing"}>
  {#if status != "playing"}
    <div class="welcome">
      <div class="welcome-art" aria-hidden="true">
        <i></i><i></i><i></i><i></i><i></i>
      </div>
      <div class="welcome-content">
        <span class="eyebrow">UNII.DEV · CHAT STATS RECAP</span>
        {#if status == "loading"}
          <h1>Loading your recap</h1>
          <p>Getting the year ready...</p>
        {:else if status == "not-found"}
          <h1>User not found</h1>
          <p>Please log out and log back in, then try again.</p>
          <img src="/Where.webp" alt="where" />
          <Button href="/chatStats/recap/" primary>
            Go Back
            {#snippet iconRight()}<ArrowRight size={20} />{/snippet}
          </Button>
        {:else if status == "empty"}
          <h1>No recap data</h1>
          <p>You might not exist in the database.</p>
          <img src="/Where.webp" alt="where" />
          <LoginButton />
        {:else if status == "error"}
          <h1>Couldn't load the recap</h1>
          <p>
            The server might be experiencing issues. Please try again later.
          </p>
          <img src="/Bonk.webp" alt="bonk" />
          <Button onclick={() => void load()} primary>
            {#snippet icon()}<RotateCcw size={20} />{/snippet}
            Retry
          </Button>
        {:else if recap}
          <h1>{recap.name},<br />your {recap.year} recap</h1>
          <p>
            {type == "user"
              ? "Relive your year in chat."
              : "Celebrate your community's year in chat."}
          </p>
          {#if recap.partial}<p class="notice">
              Some statistics are unavailable. Your recap includes the data we
              have.
            </p>{/if}
          <div class="welcome-actions">
            <Button onclick={start} primary>
              {#snippet icon()}<Play size={20} fill="currentColor" />{/snippet}
              Start recap
            </Button>
            <Button href="/chatStats/recap/" secondary>Close</Button>
          </div>
        {/if}
      </div>
    </div>
  {:else if recap && slide}
    <div class="player" data-theme={index % 4}>
      <div class="decoration" aria-hidden="true">
        <i></i><i></i><i></i><i></i><i></i><i></i>
      </div>
      <header>
        <div class="progress" aria-label="Recap progress">
          {#each recap.slides as _, i}
            <div class="track">
              <span
                style:width={i < index
                  ? "100%"
                  : i == index
                    ? progress + "%"
                    : "0%"}
              ></span>
            </div>
          {/each}
        </div>
        <div class="toolbar">
          <span class="eyebrow">CHAT STATS · {recap.year} RECAP</span>
          <div class="tools">
            <Button
              class="icon"
              onclick={toggleMute}
              aria-label={muted ? "Unmute music" : "Mute music"}
              title={musicFailed
                ? "Music unavailable"
                : muted
                  ? "Unmute"
                  : "Mute"}
              disabled={musicFailed}
              icon={muted || musicFailed ? MutedIcon : MuteIcon}
              secondary
              center
            />
            {#if slide.kind != "end"}
              <Button
                class="icon"
                onclick={togglePause}
                aria-label={paused ? "Resume recap" : "Pause recap"}
                icon={paused ? PlayIcon : PauseIcon}
                secondary
                center
              />
            {/if}
            <Button
              class="icon"
              href="/chatStats/recap/"
              aria-label="Close recap"
              icon={CloseIcon}
              secondary
              center
            />
          </div>
        </div>
      </header>

      <Button
        class="edge left"
        aria-label="Previous slide"
        disabled={index == 0}
        onclick={() => go(index - 1)}
        noHover
      ></Button>
      <Button
        class="edge right"
        aria-label="Next slide"
        disabled={waiting || index == recap.slides.length - 1}
        onclick={() => go(index + 1)}
        noHover
      ></Button>

      <div class="stage">
        {#key index}
          <section class="slide" aria-label={slide.label}>
            <span class="eyebrow">{slide.label}</span>
            <h1>{slide.title}</h1>
            {#if slide.image && slide.value}
              <div class="emote-result">
                <img
                  class="emote-image"
                  src={slide.image}
                  alt={slide.value}
                />
                <div class="big-value">{slide.value}</div>
              </div>
            {:else if slide.value}
              <div class="big-value">{slide.value}</div>
            {/if}
            {#if slide.kind == "chart" && slide.items}
              <div class="chart" aria-label="Messages by month">
                {#each slide.items as item}
                  <div
                    class="bar"
                    title={item.label +
                      ": " +
                      formatNumber(item.value) +
                      " messages"}
                  >
                    <div class="bar-track">
                      <span
                        style:height={Math.max(
                          2,
                          (item.value /
                            Math.max(...slide.items.map((v) => v.value))) *
                            100,
                        ) + "%"}
                      ></span>
                    </div>
                    <small>{item.label}</small>
                    <small class="bar-total">{formatNumber(item.value)}</small>
                  </div>
                {/each}
              </div>
            {:else if slide.kind == "list" && slide.items}
              <div class="list">
                {#each slide.items as item}
                  <div>
                    <span class="list-name">
                      {#if item.image}
                        <img
                          class="list-emote"
                          src={item.image}
                          alt={item.label}
                        />
                      {/if}
                      <span>{item.label}</span>
                    </span>
                    <strong>{formatNumber(item.value)}</strong>
                  </div>
                {/each}
              </div>
            {:else if slide.kind == "quiz" && slide.items}
              <div class="choices">
                {#each slide.items as item, i}
                  <Button
                    class={"choice" +
                      (answer == i ? " selected" : "") +
                      (answer != null &&
                      item.value == Math.max(...slide.items.map((v) => v.value))
                        ? " correct"
                        : "")}
                    disabled={answer != null || paused}
                    onclick={() => choose(i)}
                    secondary
                  >
                    <small>{i == 0 ? "A" : "B"}</small>
                    <strong>{item.label}</strong>
                    {#if answer != null}<span
                        >{formatNumber(item.value)} messages</span
                      >{/if}
                  </Button>
                {/each}
              </div>
              <p class="detail" aria-live="polite">
                {#if answer == null}Choose an answer to continue.
                {:else if slide.items[answer].value == Math.max(...slide.items.map((v) => v.value))}
                  <Check size={18} /> Correct!
                {:else}The highlighted answer had more messages.{/if}
              </p>
            {:else if slide.kind == "stats" && slide.stats}
              <div class="stats-view">
                <Input
                  type="search"
                  placeholder="Search statistics..."
                  bind:value={statsQuery}
                  wide
                  aria-label="Search statistics"
                />
                <div class="stats-list">
                  {#each filteredStats as stat}
                    <div>
                      <span>{stat.label}</span><strong>{stat.value}</strong>
                    </div>
                  {:else}
                    <p class="detail">No matching statistics.</p>
                  {/each}
                </div>
              </div>
            {:else if slide.kind == "end"}
              <p class="detail">{slide.detail}</p>
              {#if slide.stats?.length}
                <div class="stats-view">
                  <Input
                    type="search"
                    placeholder="Search statistics..."
                    bind:value={statsQuery}
                    wide
                    aria-label="Search statistics"
                  />
                  <div class="stats-list">
                    {#each filteredStats as stat}
                      <div>
                        <span>{stat.label}</span><strong>{stat.value}</strong>
                      </div>
                    {:else}
                      <p class="detail">No matching statistics.</p>
                    {/each}
                  </div>
                </div>
              {/if}
              <div class="end-actions">
                <Button onclick={() => void save()} disabled={saving} primary>
                  {#snippet icon()}<Download size={20} />{/snippet}
                  {saving ? "Saving…" : "Save as image"}
                </Button>
                <Button onclick={start} secondary>
                  {#snippet icon()}<RotateCcw size={18} />{/snippet}
                  Replay
                </Button>
              </div>
              <p class="save-message" aria-live="polite">{saveMessage}</p>
            {/if}
            {#if slide.detail && slide.kind != "end"}
              <p class="detail">{slide.detail}</p>
            {/if}
          </section>
        {/key}
      </div>

      <footer>
        <Button
          class="nav"
          disabled={index == 0}
          onclick={() => go(index - 1)}
          secondary
        >
          {#snippet icon()}<ArrowLeft size={20} />{/snippet}
          Back
        </Button>
        <span>{index + 1} / {recap.slides.length}</span>
        <Button
          class="nav"
          disabled={waiting || index == recap.slides.length - 1}
          onclick={() => go(index + 1)}
          secondary
        >
          Next
          {#snippet iconRight()}<ArrowRight size={20} />{/snippet}
        </Button>
      </footer>

      {#if paused}
        <div class="pause-screen">
          <Button onclick={togglePause} primary>
            {#snippet icon()}<Play size={20} fill="currentColor" />{/snippet}
            Resume recap
          </Button>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style lang="scss">
  .recap {
    --ink: #fff;
    --accent: var(--default-accent);
    --soft: var(--text-light);
    width: 100%;
    min-height: 100dvh;
    color: var(--ink);
    position: relative;
  }

  .welcome,
  .player {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    background: var(--secondary);
  }

  .welcome {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: max(2rem, env(safe-area-inset-top))
      max(1.5rem, env(safe-area-inset-right))
      max(2rem, env(safe-area-inset-bottom))
      max(1.5rem, env(safe-area-inset-left));
  }

  .welcome-content {
    width: min(100%, 42rem);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1.25rem;
    position: relative;
    z-index: 1;
  }

  .welcome-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .welcome h1,
  .slide h1 {
    font-size: clamp(2.6rem, 7vw, 6.5rem);
    font-weight: 900;
    line-height: 0.98;
    letter-spacing: -0.065em;
    overflow-wrap: anywhere;
  }

  .welcome p,
  .detail {
    color: var(--soft);
    font-size: clamp(1.05rem, 2.2vw, 1.5rem);
  }

  .welcome-art,
  .decoration {
    position: absolute;
    pointer-events: none;
    z-index: -1;
    display: grid;
    place-items: center;
    border-radius: 50%;
  }

  .welcome-art {
    width: min(68vw, 55rem);
    aspect-ratio: 1;
    right: -25%;
    top: -25%;
    transform: rotate(-22deg) scaleX(0.8);
    opacity: 0.38;
  }

  .welcome-art i,
  .decoration i {
    position: absolute;
    inset: 0;
    border: clamp(0.5rem, 1.3vw, 1rem) solid currentColor;
    border-radius: 50%;
  }

  .welcome-art i:nth-child(2),
  .decoration i:nth-child(2) {
    inset: 8%;
  }
  .welcome-art i:nth-child(3),
  .decoration i:nth-child(3) {
    inset: 16%;
  }
  .welcome-art i:nth-child(4),
  .decoration i:nth-child(4) {
    inset: 24%;
  }
  .welcome-art i:nth-child(5),
  .decoration i:nth-child(5) {
    inset: 32%;
  }
  .decoration i:nth-child(6) {
    inset: 40%;
  }

  :global(.icon) {
    display: grid;
    place-items: center;
    color: white;
    background: rgba(20, 10, 48, 0.3);
    border-radius: 50%;
    width: 2.9rem;
    height: 2.9rem;
    text-decoration: none;
  }

  :global(.close) {
    position: absolute;
    top: max(1rem, env(safe-area-inset-top));
    right: max(1rem, env(safe-area-inset-right));
    display: grid;
    place-items: center;
    width: 2.9rem;
    min-width: 2.9rem;
    height: 2.9rem;
    min-height: 2.9rem;
    padding: 0;
    box-sizing: border-box;
    border-radius: 50%;
    color: white;
    background: rgba(20, 10, 48, 0.3);
    text-decoration: none;
  }

  .eyebrow {
    font-size: 0.8rem;
    font-weight: 800;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }

  :global(.action) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.65rem;
    padding: 0.85rem 1.5rem;
    min-height: 3.25rem;
    border-radius: 3rem;
    color: var(--primary-text);
    background: var(--accent);
    font-weight: 800;
    text-decoration: none;
  }

  .player {
    --surface: var(--secondary);
    --deep: #0a0a0a;
    --ring: var(--text-light);
    --accent: var(--default-accent);
    width: 100%;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    background: linear-gradient(145deg, var(--surface), var(--deep));
    padding: max(1rem, env(safe-area-inset-top))
      max(1rem, env(safe-area-inset-right))
      max(1rem, env(safe-area-inset-bottom))
      max(1rem, env(safe-area-inset-left));

    &[data-theme="1"] {
      --surface: #191919;
      --deep: #0a0a0a;
      --ring: #9c9c9c;
      --accent: var(--default-accent);
    }

    &[data-theme="2"] {
      --surface: #1c1c1c;
      --deep: #0a0a0a;
      --ring: #9c9c9c;
      --accent: var(--default-accent);
    }

    &[data-theme="3"] {
      --surface: #252525;
      --deep: #0a0a0a;
      --ring: #9c9c9c;
      --accent: var(--default-accent);
    }
  }

  .decoration {
    color: var(--ring);
    opacity: 0.27;
    width: min(68vw, 58rem);
    aspect-ratio: 1;
    top: 4%;
    right: -22%;
    transform: rotate(-25deg) scaleX(0.8);
    transition: color 0.4s ease;
    animation: drift 16s ease-in-out infinite alternate;
  }

  header,
  footer {
    position: relative;
    z-index: 4;
    flex: 0 0 auto;
  }

  .progress {
    display: flex;
    gap: 0.25rem;
    width: 100%;
  }

  .track {
    flex: 1 1 0;
    height: 0.25rem;
    border-radius: 1rem;
    overflow: hidden;
    background: rgba(255, 255, 255, 0.28);

    span {
      display: block;
      height: 100%;
      background: white;
      border-radius: inherit;
    }
  }

  .toolbar,
  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .toolbar {
    padding-top: 0.9rem;
  }

  .tools {
    display: flex;
    gap: 0.4rem;

    :global(> a),
    :global(> button) {
      width: 2.9rem;
      min-width: 2.9rem;
      height: 2.9rem;
      min-height: 2.9rem;
      padding: 0;
      box-sizing: border-box;
      justify-content: center;
    }
  }

  .stage {
    flex: 1 1 0;
    min-height: 0;
    overflow: auto;
    display: flex;
    padding: 1rem clamp(3rem, 12vw, 12rem);
    scrollbar-width: thin;
  }

  .slide {
    margin: auto;
    width: min(100%, 55rem);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: clamp(0.65rem, 2vh, 1.5rem);
    animation: enter 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }

  .slide h1 {
    font-size: clamp(2.25rem, 6vw, 5.5rem);
  }

  .big-value {
    font-size: clamp(3rem, 10vw, 9rem);
    line-height: 0.95;
    font-weight: 900;
    letter-spacing: -0.075em;
    color: var(--accent);
    overflow-wrap: anywhere;
    max-width: 100%;
  }

  .emote-result {
    display: flex;
    align-items: center;
    gap: clamp(1.25rem, 4vw, 3.5rem);
    width: 100%;
  }

  .emote-image {
    flex: 0 0 clamp(8rem, 16vw, 12rem);
    width: clamp(8rem, 16vw, 12rem);
    height: clamp(8rem, 16vw, 12rem);
    object-fit: contain;
    image-rendering: auto;
    filter: drop-shadow(0 0.8rem 1.2rem rgba(0, 0, 0, 0.28));
  }

  .chart {
    width: 100%;
    display: flex;
    align-items: end;
    gap: clamp(0.15rem, 0.7vw, 0.65rem);
  }

  .bar {
    flex: 1 1 0;
    min-width: 0;
    text-align: center;

    small {
      font-size: clamp(0.55rem, 1.2vw, 0.85rem);
      color: var(--soft);
    }

    .bar-total {
      display: block;
      margin-top: 0.15rem;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
  }

  .bar-track {
    height: clamp(5rem, 20vh, 13rem);
    display: flex;
    flex-direction: column;
    justify-content: flex-end;

    span {
      display: block;
      background: var(--accent);
      border-radius: 0.4rem 0.4rem 0 0;
      transform-origin: bottom;
      animation: rise 0.55s ease-out both;
    }
  }

  .list {
    width: 100%;
    display: grid;
    gap: 0.4rem;

    div {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      padding: 0.55rem 0.9rem;
      border-radius: 0.75rem;
      background: rgba(0, 0, 0, 0.16);
      font-size: clamp(1rem, 2.4vw, 1.5rem);
    }
  }

  .list-name {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .list-emote {
    width: clamp(2.25rem, 5vw, 3.5rem);
    height: clamp(2.25rem, 5vw, 3.5rem);
    object-fit: contain;
  }

  .stats-view {
    width: 100%;
  }

  .stats-view {
    display: grid;
    gap: 0.5rem;
  }

  .stats-list {
    max-height: clamp(8rem, 28vh, 16rem);
    overflow-y: auto;
    display: grid;
    gap: 0.35rem;

    div {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.45rem 0.75rem;
      border: 1px solid #333;
      border-radius: 0.75rem;
      background: #111316;
      font-size: clamp(0.9rem, 1.8vw, 1.15rem);
    }

    strong {
      text-align: right;
      overflow-wrap: anywhere;
    }
  }

  .choices {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
    width: 100%;
  }

  :global(.choice) {
    min-height: 7rem;
    padding: 0.9rem;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 0.35rem;
    text-align: left;
    background: rgba(0, 0, 0, 0.2);
    border: 2px solid rgba(255, 255, 255, 0.35);
    border-radius: 1rem;
    color: white;
    overflow-wrap: anywhere;
    min-width: 0;

    strong {
      font-size: clamp(1rem, 2.5vw, 1.75rem);
    }
  }

  :global(.choice.correct) {
    border-color: var(--accent);
    background: rgba(0, 0, 0, 0.35);
  }

  :global(.choice.selected) {
    box-shadow: inset 0 0 0 1px white;
  }

  .detail {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  :global(.nav) {
    color: white;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    min-height: 2.9rem;
    padding: 0.4rem 0.8rem;
    border-radius: 2rem;
    background: rgba(0, 0, 0, 0.18);
    font-weight: 700;
  }

  footer {
    span {
      font-size: 0.85rem;
      color: var(--soft);
    }
  }

  :global(.edge) {
    position: absolute;
    z-index: 2;
    top: 6rem;
    bottom: 4.5rem;
    width: clamp(2.5rem, 10vw, 9rem);
    background: transparent;
  }

  :global(.edge.left) {
    left: 0;
  }
  :global(.edge.right) {
    right: 0;
  }
  :global(.edge:disabled) {
    opacity: 1;
    cursor: default !important;
  }

  .pause-screen {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: grid;
    place-items: center;
    background: rgba(15, 8, 30, 0.75);
    backdrop-filter: blur(8px);
  }

  .notice {
    font-size: 0.9rem;
  }

  .save-message {
    font-size: 0.95rem;
    color: var(--soft);
  }

  .end-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  @keyframes drift {
    from {
      transform: rotate(-25deg) scaleX(0.8);
    }
    to {
      transform: rotate(-18deg) scaleX(0.85);
    }
  }

  @keyframes rise {
    from {
      transform: scaleY(0);
    }
    to {
      transform: scaleY(1);
    }
  }

  @keyframes enter {
    from {
      opacity: 0;
      transform: translateY(0.7rem);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (max-width: 600px) {
    .player {
      padding-left: max(0.75rem, env(safe-area-inset-left));
      padding-right: max(0.75rem, env(safe-area-inset-right));
    }

    .toolbar .eyebrow {
      font-size: 0.65rem;
      letter-spacing: 0.08em;
    }

    .stage {
      padding: 0.75rem 2.75rem;
    }

    :global(.edge) {
      width: 2.75rem;
    }

    .choices {
      gap: 0.45rem;
    }

    :global(.choice) {
      padding: 0.65rem;
      min-height: 6rem;
    }

    .decoration {
      width: 95vw;
      right: -38%;
    }

    :global(.nav) {
      padding: 0.4rem 0.65rem;
    }

    .emote-result {
      gap: 1rem;
    }

    .emote-image {
      flex-basis: 7rem;
      width: 7rem;
      height: 7rem;
    }
  }

  @media (max-height: 520px) {
    .stage {
      padding-top: 0.5rem;
      padding-bottom: 0.5rem;
    }
    .slide {
      gap: 0.5rem;
    }
    .slide h1 {
      font-size: clamp(1.8rem, 5vw, 3rem);
    }
    .big-value {
      font-size: clamp(2.2rem, 7vw, 4rem);
    }
    .bar-track {
      height: 5rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .slide {
      animation: none;
    }
    .decoration,
    .bar-track span {
      animation: none;
      transition: none;
    }
  }
</style>

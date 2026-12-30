<script lang="ts">
  import { ArrowRight, Radio, User, X } from "@lucide/svelte";
  import Button from "$components/inputs/Button.svelte";
  import { API_URL, site_title } from "$stores/global";
  import LoginButton from "$components/LoginButton.svelte";
  import type { ValidatedUser } from "$lib/twitch";
  import { getCookie } from "$lib/cookie";
  import { onMount } from "svelte";

  let id = $state("");
  let login = $derived(getCookie("login"));
  let error = $state();

  type Streamer = { channel_id: string; username: string };
  type Streamers = Streamer[];

  let streamers = $state<Streamers>([]);

  function getStreamers() {
    fetch(API_URL + "/v4/channels")
      .then(async (result) => {
        streamers = (await result.json()) as Streamers;
      })
      .catch((err) => {
        error = "no_steamers";
      });
  }

  function initRecap() {
    const user_id = getCookie("user_id");

    if (user_id) {
      id = user_id;
      getStreamers();
    }
  }

  site_title.set("Chat Stats Recap");

  const onLogOut = () => (id = "");

  function onValidation(user: ValidatedUser) {
    if (!user) error = "invalid_user";

    initRecap();
  }

  onMount(() => initRecap());
</script>

{#snippet iconFoward()}<ArrowRight size={20} />{/snippet}

<div class="landing">
  <div class="content">
    <span class="eyebrow">CHAT STATS RECAP</span>
    <h1>Your year in chat.</h1>
    <div class="buttons">
      <LoginButton {onLogOut} {onValidation} scopes={[]} validate />
      <Button href="/chatStats/" secondary>
        {#snippet icon()}<X size={22} />{/snippet}
        Close
      </Button>
    </div>
    {#if id}
      <div class="buttons">
        <Button href="/chatStats/recap/user/" primary iconRight={iconFoward}>
          {#snippet icon()}<User size={20} />{/snippet}
          User recap
        </Button>

        {#if !streamers.length}
          <small>Getting Streamers...</small>
        {:else if streamers.length}
          {#if streamers.find((s: Streamer) => s["channel_id"] == id)}
            <Button
              iconRight={iconFoward}
              secondary
              href="/chatStats/recap/channel/"
            >
              {#snippet icon()}<Radio size={18} />{/snippet}
              Streamer
            </Button>
          {/if}
        {/if}
      </div>

      <small>{login} · {id}</small>
    {/if}

    {#if error == "invalid_user"}
      <div class="error">
        <img src="/Bonk.webp" alt="bonk" />
        <h3>Token could not be validated</h3>
        <small>Please retry in a moment...</small>
      </div>
    {:else if error == "no_steamers"}
      <div class="error">
        <img src="/Where.webp" alt="where" />
        <h3>We couldn't get tracked streamers</h3>
        <small>Our servers may be experiencing issues</small>
      </div>
    {/if}
  </div>
</div>

<style lang="scss">
  .landing {
    position: relative;
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: max(4.5rem, env(safe-area-inset-top))
      max(1.5rem, env(safe-area-inset-right))
      max(2rem, env(safe-area-inset-bottom))
      max(1.5rem, env(safe-area-inset-left));
    background: linear-gradient(145deg, var(--secondary), #0a0a0a);
    color: var(--text);
  }

  .buttons {
    display: flex;
    gap: 0.5rem;
  }

  .content {
    width: min(100%, 36rem);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1rem;
  }

  .eyebrow {
    font-size: 0.8rem;
    font-weight: 800;
    letter-spacing: 0.16em;
  }

  h1 {
    font-size: clamp(3rem, 9vw, 6rem);
    line-height: 0.95;
    font-weight: 900;
    letter-spacing: -0.07em;
  }
</style>

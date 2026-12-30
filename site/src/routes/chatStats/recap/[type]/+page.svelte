<script lang="ts">
  import { page } from "$app/state";
  import Player from "$components/recap/Player.svelte";
  import { getCookie } from "$lib/cookie";

  const type = $derived(page.params.type);
  const id = $derived(getCookie("user_id"));
</script>

<p id="user-id">{id}</p>

{#if (type == "user" || type == "channel") && id}
  <Player {type} {id} />
{:else}
  <div class="invalid">
    <h1>Recap not found</h1>
    <a href="/chatStats/recap/">Go Back</a>
    <small>User ID: {id}</small>
    <small>type: {type}</small>
  </div>
{/if}

<style lang="scss">
  .invalid {
    min-height: 100dvh;
    display: grid;
    place-content: center;
    gap: 1rem;
    text-align: center;
  }

  #user-id {
    all: unset;
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: 0;
    z-index: 100;
    display: block;
    color: rgba(255, 255, 255, 0.25);
  }
</style>

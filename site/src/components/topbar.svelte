<script lang="ts">
  import LoginButton from "../components/LoginButton.svelte";
  import { showLogin } from "../stores/global";
  import { dev } from "$app/environment";
</script>

<topbar>
  <a href="/" data-sveltekit-preload-data="off">
    unii.dev {#if dev}
      <small id="dev-version">DEV</small>
    {/if}
  </a>

  {#if $showLogin}
    <LoginButton validate />
  {/if}
</topbar>

<style lang="scss">
  small {
    font-size: 1rem;
  }

  topbar {
    height: 2.5rem;
    display: inline-flex;
    padding-block: 0.5rem;
    justify-content: space-between;
    align-items: center;
    overflow: hidden;
    width: 100%;

    a {
      font-size: 1.5rem;
      font-weight: bold;
    }
  }
</style>

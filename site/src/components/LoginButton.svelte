<script lang="ts">
  import { onMount } from "svelte";

  import { delCookie, getCookie, setCookie } from "$lib/cookie";
  import Button from "./inputs/Button.svelte";
  import { validateToken, type ValidatedUser } from "$lib/twitch";

  let userToken = $state<string | null>(null);

  type Props = {
    onToken?: (token: string) => void;
    onValidation?: (data: ValidatedUser) => void;
    onLogOut?: () => void;
    clientId?: string;
    scopes?: string[];
    cookies?: {
      token: string;
      login?: string;
      user_id?: string;
      client_id?: string;
    };
    age?: number;
    validate?: boolean;
  };

  const {
    onToken,
    onValidation,
    onLogOut,
    clientId = "t3kbxbtqduq1nunrzeg3s18vdhhc1m",
    scopes = ["user:read:moderated_channels"],
    cookies = {
      token: "twitchToken",
      login: "login",
      user_id: "user_id",
      client_id: "client_id",
    },
    age = 1,
    validate = false,
  }: Props = $props();

  async function handleToken(token: string) {
    const validated = await validateToken(token);

    if (validated) {
      if (cookies["login"]) setCookie(cookies["login"], validated.login, 1);
      if (cookies["user_id"]) setCookie(cookies["user_id"], validated.id, 1);
      if (cookies["client_id"])
        setCookie(cookies["client_id"], validated.client_id, 1);
    }

    return validated;
  }

  function openTwitchPopup() {
    const redirectUri = `${window.location.origin}/auth`;

    if (userToken) {
      userToken = null;
      for (const cookie of Object.values(cookies)) {
        delCookie(cookie);
      }
      onLogOut?.();
      return;
    }

    const oauthUrl = new URL("https://id.twitch.tv/oauth2/authorize");

    oauthUrl.searchParams.set("client_id", clientId);
    oauthUrl.searchParams.set("redirect_uri", redirectUri);
    oauthUrl.searchParams.set("response_type", "token");
    oauthUrl.searchParams.set("scope", scopes.join(" "));

    const width = 500;
    const height = 700;
    const left = window.screenX + (window.innerWidth - width) / 2;
    const top = window.screenY + (window.innerHeight - height) / 2;

    window.open(
      oauthUrl,
      "TwitchLogin",
      `width=${width},height=${height},left=${left},top=${top}`,
    );
  }

  onMount(() => {
    userToken = getCookie(cookies["token"]);
    if (userToken) onToken?.(userToken);

    window.addEventListener("message", (event) => {
      if (event.origin !== window.location.origin) return;

      if (event.data?.twitchToken) {
        userToken = event.data.twitchToken;

        if (userToken) {
          setCookie(cookies["token"], userToken, age);
          onToken?.(userToken);
          console.log("Token saved!");

          if (validate)
            handleToken(userToken).then((result) => onValidation?.(result));
        }
      }
    });
  });
</script>

<Button primary aria-label="Login" onclick={openTwitchPopup}>
  {#if userToken}
    Logout
  {:else}
    Login with Twitch
  {/if}
</Button>

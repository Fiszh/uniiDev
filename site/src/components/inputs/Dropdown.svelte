<script lang="ts">
    import type { HTMLAttributes } from "svelte/elements";
    import type { Snippet } from "svelte";
    import { ChevronDown, ChevronUp } from "@lucide/svelte";

    type Props = {
        icon?: Snippet;
        dropdown?: Snippet;
        children?: Snippet;
        listExpanded?: () => void;
        value?: string;
        reversed?: boolean;
        searchable?: boolean;
        placeholder?: string;
        query?: string;
    } & HTMLAttributes<HTMLDivElement>;

    let {
        icon,
        dropdown,
        children,
        listExpanded,
        value = $bindable(""),
        reversed = false,
        searchable = false,
        placeholder,
        query = $bindable(""),
        ...restProps
    }: Props = $props();

    let expanded = $state(false);
    let root = $state<HTMLDivElement>();
    let trigger = $state<HTMLButtonElement>();
    const menuId = $props.id();

    function toggle() {
        expanded = !expanded;
        if (expanded) listExpanded?.();
    }

    export function close(focus = false) {
        expanded = false;
        if (focus) trigger?.focus();
    }

    function outside(event: Event) {
        if (expanded && event.target instanceof Node && !root?.contains(event.target))
            close();
    }

    function onKeydown(event: KeyboardEvent) {
        if (expanded && event.key == "Escape") {
            event.preventDefault();
            close(true);
        }
    }

    function onSearch(event: Event) {
        if (!(event.currentTarget instanceof HTMLInputElement)) return;
        value = event.currentTarget.value;
        query = value;
        if (!expanded) {
            expanded = true;
            listExpanded?.();
        }
    }
</script>

<svelte:window onpointerdown={outside} onfocusin={outside} onkeydown={onKeydown} />

<div
    {...restProps}
    bind:this={root}
    class="dropdown"
    class:expanded
    class:reversed
>
    {#if !searchable}
        <button
            type="button"
            id="top"
            bind:this={trigger}
            aria-expanded={expanded}
            aria-controls={menuId}
            onclick={toggle}
        >
            {@render icon?.()}
            <span id="child-render">{@render children?.()}</span>
            {#if expanded}<ChevronUp size="1rem" />{:else}<ChevronDown size="1rem" />{/if}
        </button>
    {:else}
        <label id="top">
            {@render icon?.()}
            <input
                {value}
                {placeholder}
                oninput={onSearch}
                onfocus={() => {
                    if (!expanded) {
                        expanded = true;
                        listExpanded?.();
                    }
                }}
                aria-expanded={expanded}
                aria-controls={menuId}
            />
            {#if expanded}<ChevronUp size="1rem" />{:else}<ChevronDown size="1rem" />{/if}
        </label>
    {/if}
    <div id={menuId} class="menu" inert={!expanded}>
        {@render dropdown?.()}
    </div>
</div>

<style lang="scss">
    .dropdown {
        display: flex;
        flex-direction: column;
        background-color: var(--secondary);
        border-radius: 10px;
        position: relative;
        white-space: nowrap;
        min-width: min(15rem, 100%);

        input {
            height: 100%;
            width: 100%;
            outline: none;
            border: none;
            background: none;
            color: inherit;
        }

        #child-render {
            width: 100%;
            text-align: left;
        }

        .menu {
            display: flex;
            flex-direction: column;
            z-index: 9999;
            max-height: 0;
            overflow: hidden;
            border-radius: 0 0 10px 10px;
            position: absolute;
            top: 100%;
            background-color: var(--secondary);
            width: 100%;
            white-space: normal;
            overflow-y: auto;
            overflow-x: hidden;
        }

        &.expanded {
            border-radius: 10px 10px 0 0;

            .menu {
                border-top: 2px solid var(--secondary-active);
                max-height: 20dvh;
            }

            &.reversed .menu {
                top: auto;
                bottom: 100%;
                border-radius: 10px 10px 0 0;
            }
        }
    }

    #top {
        background: none;
        border: none;
        color: currentColor;
        display: inline-flex;
        align-items: center;
        font-size: inherit;
        cursor: pointer;
        gap: 0.5rem;
        padding: 0.5rem;
    }
</style>

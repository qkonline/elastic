<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import { cubicOut } from 'svelte/easing';
  import { slide } from 'svelte/transition';
  import { type FoldId, isOpen, setOpen } from '../lib/folds.svelte';
  import { reducedMotion } from '../lib/ui.svelte';
  import SectionHead from './SectionHead.svelte';
  import { type CardId, CARDS } from '../lib/types';

  // A list on the day (Checklist, Habits, Projects, Someday) under its title bar. Every list
  // works the same way (30 Nov 2026, the user asked): the bar folds it to just the bar and opens
  // it again, on every screen, kept on this device (`folds.svelte.ts`); until it's been folded or
  // opened here it's as `fallback` says. The row at the foot (`foot`) adds to it.
  let {
    id,
    label,
    icon,
    tally = '',
    count,
    children,
    foot,
    list = $bindable(null),
    kind = '',
    fallback = true,
  }: {
    id: FoldId;
    label: string;
    icon: 'checks' | 'habits' | 'projects' | 'someday';
    /** "1/5": how many are done. */
    tally?: string;
    count: number;
    /** The entries, as <li>s. */
    children: Snippet;
    /** Under the entries: the Add row. */
    foot?: Snippet;
    list?: HTMLUListElement | null;
    /** An extra class for the section (what's in it). */
    kind?: string;
    /** Open until it's been folded or opened on this device. */
    fallback?: boolean;
  } = $props();

  const opened = $derived(isOpen(id, fallback));
  // Today's cards can be moved by their title bars (Someday stays at the foot).
  const card = untrack(() => (CARDS.includes(id as CardId) ? (id as CardId) : undefined));
  const uid = untrack(() => `sec-${id}`);
  const unfold = () => ({ duration: reducedMotion.current ? 0 : 220, easing: cubicOut });
</script>

<section class="sec {kind}" class:barred={!opened} aria-label={label} data-card={card}>
  <SectionHead
    {icon}
    title={label}
    {tally}
    inset
    open={opened}
    ontoggle={() => setOpen(id, !opened)}
    controls={uid}
    {card}
  />
  {#if opened}
    <div class="all" id={uid} transition:slide={unfold()}>
      {#if count}
        <ul bind:this={list}>
          {@render children()}
        </ul>
      {/if}
      {#if foot}{@render foot()}{/if}
    </div>
  {/if}
</section>

<style>
  .sec {
    display: flex;
    flex-direction: column;
    margin: 14px var(--px) 2px;
    padding-bottom: 6px;
    border-radius: var(--r-card);
    background: var(--raised);
  }
  .sec.barred {
    padding-bottom: 0;
  }
  .all {
    display: flex;
    flex-direction: column;
  }
  ul {
    position: relative; /* rows measure their place (offsetTop) from the list */
    list-style: none;
    margin: 0;
    padding: 2px 14px 0 16px;
  }
</style>

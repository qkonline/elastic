<script lang="ts">
  import { planner as P } from '../lib/planner.svelte';

  // At the foot of Today on a phone: the way to your lists, and the tasks with no day yet in them.
  const loose = $derived(P.someday.length);
</script>

<button class="link" onclick={() => P.openScreen({ type: 'lists' })}>
  <svg viewBox="0 0 22 22" width="20" height="20" aria-hidden="true">
    <path d="M8 6h11M8 11h11M8 16h11" class="a" />
    <circle cx="4" cy="6" r="1.2" class="b" />
    <circle cx="4" cy="11" r="1.2" class="b" />
    <circle cx="4" cy="16" r="1.2" class="b" />
  </svg>
  <span class="t">Lists</span>
  {#if loose}<span class="n">{loose} with no day yet</span>{/if}
  <svg class="go" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5" /></svg>
</button>

<style>
  .link {
    display: flex;
    align-items: center;
    gap: 10px;
    width: calc(100% - 2 * var(--px));
    min-height: 44px;
    margin: 14px var(--px) 2px;
    padding: 0 14px 0 12px;
    box-sizing: border-box;
    border: none;
    border-radius: var(--r-card);
    background: color-mix(in oklab, var(--accent) 10%, var(--raised));
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  svg {
    flex: none;
    fill: none;
    stroke-width: 1.8;
    stroke-linecap: round;
  }
  .a {
    stroke: var(--accent);
  }
  .b {
    stroke: var(--now);
  }
  .t {
    flex: 1;
    font: 600 15px/1.2 var(--font);
    letter-spacing: -0.01em;
  }
  .n {
    font: 500 13px/1 var(--font);
    color: var(--muted);
  }
  .go {
    stroke: var(--muted);
    stroke-width: 1.6;
    stroke-linejoin: round;
  }
</style>

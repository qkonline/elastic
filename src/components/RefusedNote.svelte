<script lang="ts">
  import { planner as P } from '../lib/planner.svelte';
  import Refused from './Refused.svelte';

  // The account wouldn't take some changes made here: they're only on this device. Said on Today
  // (and the other screens) as well as in the account sheet, since it needs an answer.
</script>

{#if P.syncStatus === 'refused'}
  <div class="banner" role="alert">
    <p class="t">Some changes couldn't sync. They're only on this device.</p>
    <p class="s">Keep a copy of them, or go with what your account has.</p>
    <Refused />
  </div>
{/if}

<style>
  .banner {
    margin: 10px var(--px) 0;
    padding: 12px 12px 12px 16px;
    border-radius: var(--r-card);
    background: rgba(248, 113, 113, 0.08);
    box-shadow: inset 0 0 0 1.5px rgba(248, 113, 113, 0.55);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }
  p {
    margin: 0;
  }
  .t {
    font: 400 15px/1.3 var(--font);
    color: var(--redT);
  }
  .s {
    font: 400 13px/1.45 var(--font);
    color: var(--muted);
  }
</style>

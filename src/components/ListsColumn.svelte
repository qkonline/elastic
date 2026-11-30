<script lang="ts">
  import ListsPanel from './ListsPanel.svelte';

  // Beside the plan on a computer or a wide iPad, while no task is open there: the lists, with
  // what's in each this week and what has no day yet (drag one onto a day to plan it). An open
  // task covers it, and closing the task shows it again.
</script>

<aside class="col" aria-label="Lists">
  <ListsPanel drag />
</aside>

<style>
  .col {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 3;
    width: 400px;
    box-sizing: border-box;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 24px;
    background: var(--bg);
    border-left: 1px solid var(--border);
  }
  @media (min-width: 1440px) {
    .col {
      width: 440px;
    }
  }
</style>

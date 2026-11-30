<script lang="ts">
  // The last row of a list: "Add a check", "Add a task", "Add to Someday". It opens New task set
  // for that list (30 Nov 2026, the user asked for this over a + in the title bar or a line to
  // type in): every list adds the same way.
  let { label, onclick }: { label: string; onclick: () => void } = $props();
</script>

<button class="add-row" {onclick}>
  <span class="plus" aria-hidden="true">+</span>{label}
</button>

<style>
  .add-row {
    width: 100%;
    height: 48px;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 16px;
    border: none;
    border-radius: var(--r-card);
    background: transparent;
    color: var(--muted);
    font: 400 15px/1 var(--font);
    text-align: left;
    cursor: pointer;
  }
  .plus {
    flex: none;
    width: 22px;
    height: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    border: 1.5px dashed var(--faint);
    border-radius: var(--r-sm);
    font-size: 14px;
  }
  @media (hover: hover) {
    .add-row:hover {
      color: var(--text);
    }
  }
</style>

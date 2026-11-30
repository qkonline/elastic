<script lang="ts">
  import { untrack } from 'svelte';
  import { planner as P } from '../lib/planner.svelte';
  import type { Hue, List } from '../lib/types';
  import { MY_TASKS } from '../lib/types';
  import DisarmBar from './DisarmBar.svelte';
  import Fields from './Fields.svelte';
  import SaveRow from './SaveRow.svelte';

  // A list's name, colour and place, and whether new tasks go in it: a draft until Add list or
  // Save. A new list (`list` null) isn't stored until then. My tasks can't be deleted.
  let { list, onclose }: { list: List | null; onclose: () => void } = $props();

  const isNew = untrack(() => !list);
  let name = $state(untrack(() => list?.name ?? ''));
  let hue = $state<Hue>(untrack(() => list?.hue ?? 'indigo'));
  const wasDefault = untrack(() => !!list && P.defaultList().id === list.id);
  let isDefault = $state(wasDefault);
  const ok = $derived(
    !!name.trim() && (isNew || name.trim() !== list!.name || hue !== list!.hue || isDefault !== wasDefault),
  );
  const at = $derived(list ? P.allLists.findIndex((l) => l.id === list.id) : -1);

  async function save() {
    if (!ok) return;
    let id = list?.id;
    if (isNew) id = P.addList({ name, hue }).id;
    else if (name.trim() !== list!.name || hue !== list!.hue) await P.editList(list!.id, { name, hue });
    if (isDefault !== wasDefault) P.setSettings({ defList: isDefault ? id! : MY_TASKS });
    onclose();
  }
</script>

<div class="form">
  <input
    class="name"
    data-autofocus
    bind:value={name}
    placeholder="List name, like Work"
    aria-label="List name"
    maxlength="60"
    onkeydown={(e) => e.key === 'Enter' && !e.isComposing && save()}
  />
  <Fields field="colour" {hue} onHue={(h) => (hue = h)} ringBg="var(--raised)" />
  <p class="note">Its tasks take this colour, unless one is given its own.</p>
  <button type="button" class="chip" aria-pressed={isDefault} onclick={() => (isDefault = !isDefault)}>
    New tasks go here
  </button>
  {#if list && P.allLists.length > 1}
    <div class="order">
      <button type="button" class="btn-plain" disabled={at <= 0} onclick={() => P.moveList(list.id, -1)}>Move up</button
      >
      <button
        type="button"
        class="btn-plain"
        disabled={at >= P.allLists.length - 1}
        onclick={() => P.moveList(list.id, 1)}>Move down</button
      >
    </div>
  {/if}
  <div class="foot">
    {#if list && list.id !== MY_TASKS && P.armed('list', list.id)}
      <span class="confirm">
        Delete {list.name}? Its tasks go to My tasks.
        <button class="btn-yes" onclick={() => P.removeList(list.id)} {@attach (el) => el.focus()}>Delete</button>
        <button class="btn-no" onclick={() => P.disarm()}>Cancel</button>
        <DisarmBar />
      </span>
    {:else}
      {#if list && list.id !== MY_TASKS}
        <button class="del" onclick={() => P.arm('list', list.id)}>Delete list</button>
      {/if}
      <SaveRow label={isNew ? 'Add list' : 'Save'} {ok} onsave={save} oncancel={onclose} />
    {/if}
  </div>
</div>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px 16px 12px;
  }
  .name {
    height: 44px;
    padding: 0 12px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text);
    font: 500 16px/1.2 var(--font);
  }
  .note {
    margin: -4px 0 0;
    font: 400 13px/1.4 var(--font);
    color: var(--muted);
  }
  .chip {
    align-self: flex-start;
  }
  .order {
    display: flex;
    gap: 8px;
  }
  .foot {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    min-height: 40px;
  }
  .foot > :global(.saverow) {
    margin-left: auto;
  }
  .del {
    height: 40px;
    border: none;
    background: transparent;
    color: var(--redT);
    font: 400 13px/1 var(--font);
    cursor: pointer;
    padding: 0;
  }
  .confirm {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font: 400 14px/1.3 var(--font);
    color: var(--text);
  }
</style>

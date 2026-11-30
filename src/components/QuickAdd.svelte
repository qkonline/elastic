<script lang="ts">
  import { pastedSteps } from '../lib/steps';

  // The line at the foot of a list: type a name, Enter (or Add) adds it there, and the field
  // stays for the next one. Pasted lines wait as a list until Enter or Add, like subtasks; Escape
  // clears it. The list's + opens New task for anything more.
  let { label, onadd }: { label: string; onadd: (titles: string[]) => void } = $props();

  let text = $state('');
  let queued: string[] = $state([]);
  const all = $derived([...queued, ...(text.trim() ? [text.trim()] : [])]);

  function add() {
    if (!all.length) return;
    onadd(all);
    text = '';
    queued = [];
  }
</script>

<div class="qa">
  <div class="line">
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
    <input
      type="text"
      placeholder={label}
      aria-label={label}
      enterkeyhint="done"
      autocomplete="off"
      bind:value={text}
      onpaste={(e) => {
        const lines = pastedSteps(e);
        if (!lines) return;
        queued = [...queued, ...lines];
        text = '';
      }}
      onkeydown={(e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          add();
        } else if (e.key === 'Escape' && all.length) {
          e.preventDefault();
          e.stopPropagation();
          text = '';
          queued = [];
        }
      }}
    />
    {#if all.length}
      <button class="add-go" onclick={add}>{all.length > 1 ? `Add ${all.length}` : 'Add'}</button>
    {/if}
  </div>
  {#if queued.length}
    <ul class="queued" aria-label="To add">
      {#each queued as q, i (i)}<li>{q}</li>{/each}
    </ul>
  {/if}
</div>

<style>
  .qa {
    padding: 2px 14px 4px 16px;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
  }
  svg {
    flex: none;
    margin-left: 5px;
    fill: none;
    stroke: var(--faint);
    stroke-width: 1.8;
    stroke-linecap: round;
  }
  input {
    flex: 1;
    min-width: 0;
    height: 40px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text);
    font: 400 15px/1.2 var(--font);
    outline: none;
  }
  input::placeholder {
    color: var(--faint);
  }
  .line:focus-within svg {
    stroke: var(--accentT);
  }
  .line:has(input:focus-visible) {
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .add-go {
    flex: none;
    height: 34px;
    padding: 0 14px;
    border: none;
    border-radius: var(--r-ctl);
    background: var(--text);
    color: var(--bg);
    font: 500 14px/1 var(--font);
    cursor: pointer;
  }
  .queued {
    margin: 0 0 6px 33px;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .queued li {
    font: 400 14px/1.3 var(--font);
    color: var(--muted);
  }
  .queued li::before {
    content: '· ';
  }
</style>

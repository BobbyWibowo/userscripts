import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const loadLibrary = async () => {
  vi.resetModules();
  delete globalThis.UserscriptSettings;
  await import('../../src/lib/settings-panel.js');
  return globalThis.UserscriptSettings;
};

const createStorage = (initial = {}) => {
  const values = new Map(Object.entries(initial));
  return {
    values,
    get: vi.fn((key, fallback) => values.has(key) ? values.get(key) : fallback),
    set: vi.fn((key, value) => values.set(key, value))
  };
};

const dispatchBeforeUnload = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('shared settings panel', () => {
  let panels;

  beforeEach(() => {
    panels = [];
    document.body.innerHTML = '';
    document.head.querySelector('[data-userscript-settings]')?.remove();
  });

  afterEach(() => {
    for (const panel of panels) panel.destroy();
    delete globalThis.UserscriptSettings;
    document.body.innerHTML = '';
    document.head.querySelector('[data-userscript-settings]')?.remove();
  });

  const createPanel = async options => {
    const library = await loadLibrary();
    const panel = library.createSettingsPanel(options);
    panels.push(panel);
    return panel;
  };

  it('renders fields, tabs, and defaults', async () => {
    const storage = createStorage();
    const panel = await createPanel({
      title: 'Test settings',
      height: '500px',
      storage,
      fields: {
        MODE: {
          type: 'select',
          label: 'Mode',
          default: 'prod',
          options: { prod: 'Production', debug: 'Debug' },
          tab: 'General'
        },
        ENABLED: { type: 'checkbox', label: 'Enabled', default: true, tab: 'General' },
        LIMIT: { type: 'number', label: 'Limit', default: 10, min: 1, tab: 'Advanced' }
      }
    });

    panel.open();

    expect(document.querySelector('.us-settings')).not.toBeNull();
    expect(document.querySelector('.us-settings').style.getPropertyValue('--us-settings-height'))
      .toBe('500px');
    expect(document.querySelector('.us-settings-close svg')).not.toBeNull();
    expect(document.querySelector('.us-settings-title').textContent).toBe('Test settings');
    expect([...document.querySelectorAll('.us-settings-tab')].map(tab => tab.textContent))
      .toEqual(['General', 'Advanced']);
    expect(document.querySelector('[data-key="MODE"] select').value).toBe('prod');
    expect(document.querySelector('[data-key="ENABLED"] input[type="checkbox"]').checked).toBe(true);
    expect(document.querySelector('[data-key="LIMIT"] input[type="number"]').value).toBe('10');

    const tabs = [...document.querySelectorAll('.us-settings-tab')];
    tabs[1].click();
    expect(panel.activeTabIndex).toBe(1);
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(document.querySelectorAll('.us-settings-pane')[1].hidden).toBe(false);
    panel.close();
  });

  it('applies field attrs to textarea, select, and input controls', async () => {
    const panel = await createPanel({
      storage: createStorage(),
      fields: {
        NOTES: {
          type: 'textarea',
          label: 'Notes',
          tab: 'General',
          default: '',
          attrs: { spellcheck: 'false', autocomplete: 'off', title: null }
        },
        MODE: {
          type: 'select',
          label: 'Mode',
          tab: 'General',
          default: 'prod',
          options: { prod: 'Production' },
          attrs: { autocomplete: 'off' }
        },
        IDS: {
          type: 'text',
          label: 'IDs',
          tab: 'General',
          default: '',
          attrs: { inputmode: 'numeric', pattern: '[0-9]+' }
        }
      }
    });

    panel.open();

    // Textareas used to drop attrs entirely (spellcheck declarations were inert).
    const textarea = document.querySelector('[data-key="NOTES"] textarea');
    expect(textarea.getAttribute('spellcheck')).toBe('false');
    expect(textarea.getAttribute('autocomplete')).toBe('off');
    // Nullish attr values are skipped, not stringified.
    expect(textarea.hasAttribute('title')).toBe(false);

    const select = document.querySelector('[data-key="MODE"] select');
    expect(select.getAttribute('autocomplete')).toBe('off');

    const input = document.querySelector('[data-key="IDS"] input');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('pattern')).toBe('[0-9]+');
    panel.close();
  });

  it('supports keyboard tab navigation with roving focus', async () => {
    const panel = await createPanel({
      title: 'Keyboard tabs',
      storage: createStorage(),
      fields: {
        A: { type: 'text', default: 'a', tab: 'First' },
        B: { type: 'text', default: 'b', tab: 'Second' },
        C: { type: 'text', default: 'c', tab: 'Third' }
      }
    });

    panel.open();
    const tabs = [...document.querySelectorAll('.us-settings-tab')];
    const press = key => tabs[panel.activeTabIndex].dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    );
    tabs[0].focus();
    press('ArrowRight');
    expect(panel.activeTabIndex).toBe(1);
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1].tabIndex).toBe(0);
    expect(tabs[0].tabIndex).toBe(-1);
    press('End');
    expect(panel.activeTabIndex).toBe(2);
    press('ArrowRight');
    expect(panel.activeTabIndex).toBe(0);
    press('ArrowLeft');
    expect(panel.activeTabIndex).toBe(2);
    press('Home');
    expect(panel.activeTabIndex).toBe(0);
    panel.close();
  });

  it('injects styles through GM_addStyle when available', async () => {
    const original = globalThis.GM_addStyle;
    const style = document.createElement('style');
    const addStyle = vi.fn(css => {
      style.textContent = css;
      document.head.append(style);
      return style;
    });
    globalThis.GM_addStyle = addStyle;
    try {
      const library = await loadLibrary();
      library.ensureStyles();
      library.ensureStyles();
      expect(addStyle).toHaveBeenCalledOnce();
      expect(addStyle).toHaveBeenCalledWith(library.css);
      expect(document.querySelectorAll('style[data-userscript-settings]')).toHaveLength(1);
      expect(style.textContent).toBe(library.css);
    } finally {
      if (original === undefined) delete globalThis.GM_addStyle;
      else globalThis.GM_addStyle = original;
    }
  });

  it('falls back to a style element when GM_addStyle fails', async () => {
    const original = globalThis.GM_addStyle;
    globalThis.GM_addStyle = vi.fn(() => { throw new Error('blocked'); });
    try {
      const library = await loadLibrary();
      expect(() => library.ensureStyles()).not.toThrow();
      expect(document.querySelectorAll('style[data-userscript-settings]')).toHaveLength(1);
    } finally {
      if (original === undefined) delete globalThis.GM_addStyle;
      else globalThis.GM_addStyle = original;
    }
  });

  it('writes only changed values through per-key storage', async () => {
    const storage = createStorage({ MODE: 'prod', LIMIT: 10 });
    const panel = await createPanel({
      title: 'Storage',
      storage,
      closeOnSave: false,
      fields: {
        MODE: {
          type: 'select',
          default: 'prod',
          options: { prod: 'Production', debug: 'Debug' }
        },
        ENABLED: { type: 'checkbox', default: false },
        LIMIT: { type: 'number', default: 10, min: 1 }
      }
    });

    panel.open();
    document.querySelector('[data-key="MODE"] select').value = 'debug';
    document.querySelector('[data-key="MODE"] select').dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('[data-key="LIMIT"] input').value = '20';
    document.querySelector('[data-key="LIMIT"] input').dispatchEvent(new Event('input', { bubbles: true }));

    expect(await panel.save()).toBe(true);
    expect(storage.set).toHaveBeenCalledWith('MODE', 'debug');
    expect(storage.set).toHaveBeenCalledWith('LIMIT', 20);
    expect(storage.set).not.toHaveBeenCalledWith('ENABLED', expect.anything());
    expect(panel.getValues()).toEqual({ MODE: 'debug', ENABLED: false, LIMIT: 20 });
    panel.close();
  });

  it('keeps dismissed edits when retainPending is enabled and warns before unload', async () => {
    const storage = createStorage({ NAME: 'original' });
    const panel = await createPanel({
      title: 'Pending',
      storage,
      closeOnSave: false,
      retainPending: true,
      fields: {
        NAME: { type: 'text', default: 'original' }
      }
    });

    panel.open();
    const input = document.querySelector('[data-key="NAME"] input');
    input.value = 'edited';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(dispatchBeforeUnload()).toBe(true);

    panel.close();
    expect(document.querySelector('.us-settings')).toBeNull();
    expect(dispatchBeforeUnload()).toBe(true);

    panel.open();
    expect(document.querySelector('[data-key="NAME"] input').value).toBe('edited');
    const reopened = document.querySelector('[data-key="NAME"] input');
    reopened.value = 'original';
    reopened.dispatchEvent(new Event('input', { bubbles: true }));
    expect(dispatchBeforeUnload()).toBe(false);
    panel.close();
    expect(dispatchBeforeUnload()).toBe(false);
  });

  it('retains edits when the dialog is closed externally', async () => {
    const panel = await createPanel({
      title: 'External close',
      storage: createStorage({ NAME: 'original' }),
      retainPending: true,
      fields: {
        NAME: { type: 'text', default: 'original' }
      }
    });

    panel.open();
    const input = document.querySelector('[data-key="NAME"] input');
    input.value = 'edited';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    const dialog = panel.dialog;
    dialog.open = false;
    dialog.dispatchEvent(new Event('close'));
    expect(panel.isOpen).toBe(false);
    expect(dispatchBeforeUnload()).toBe(true);

    panel.open();
    expect(document.querySelector('[data-key="NAME"] input').value).toBe('edited');
    panel.close();
  });

  it('discards pending edits through Cancel when enabled', async () => {
    let closed;
    const panel = await createPanel({
      title: 'Cancel discard',
      storage: createStorage({ NAME: 'original' }),
      retainPending: true,
      discardOnCancel: true,
      onBeforeCancel: () => true,
      onClose: payload => { closed = payload; },
      fields: { NAME: { type: 'text', default: 'original' } }
    });

    panel.open();
    const input = document.querySelector('[data-key="NAME"] input');
    input.value = 'edited';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    [...document.querySelectorAll('.us-settings-button')]
      .find(button => button.textContent === 'Cancel')
      .click();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(panel.isOpen).toBe(false);
    expect(closed).toMatchObject({ saved: false, hasPending: false, discarded: true });
    expect(dispatchBeforeUnload()).toBe(false);

    panel.open();
    expect(document.querySelector('[data-key="NAME"] input').value).toBe('original');
    panel.close();
  });

  it('keeps the panel open when Cancel is declined', async () => {
    const confirm = vi.fn(() => false);
    const panel = await createPanel({
      title: 'Cancel guard',
      storage: createStorage({ NAME: 'original' }),
      retainPending: true,
      discardOnCancel: true,
      onBeforeCancel: confirm,
      fields: { NAME: { type: 'text', default: 'original' } }
    });

    panel.open();
    const input = document.querySelector('[data-key="NAME"] input');
    input.value = 'edited';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    [...document.querySelectorAll('.us-settings-button')]
      .find(button => button.textContent === 'Cancel')
      .click();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(confirm).toHaveBeenCalledOnce();
    expect(panel.isOpen).toBe(true);
    expect(document.querySelector('[data-key="NAME"] input').value).toBe('edited');
    panel.close();
  });

  it('drops pending edits when retainPending is disabled', async () => {
    const panel = await createPanel({
      title: 'No pending',
      storage: createStorage({ NAME: 'original' }),
      fields: {
        NAME: { type: 'text', default: 'original' }
      }
    });

    panel.open();
    const input = document.querySelector('[data-key="NAME"] input');
    input.value = 'edited';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    panel.close();
    expect(dispatchBeforeUnload()).toBe(false);

    panel.open();
    expect(document.querySelector('[data-key="NAME"] input').value).toBe('original');
    panel.close();
  });

  it('honors depends(), validation, and tab activation', async () => {
    const panel = await createPanel({
      title: 'Validation',
      storage: createStorage(),
      closeOnSave: false,
      fields: {
        ENABLED: { type: 'checkbox', label: 'Enabled', default: false, tab: 'General' },
        NAME: {
          type: 'text',
          label: 'Name',
          default: '',
          tab: 'General',
          depends: values => !values.ENABLED,
          validate: value => value.trim() ? '' : 'Name is required.'
        },
        LIMIT: { type: 'number', label: 'Limit', default: 1, min: 1, tab: 'Advanced' }
      }
    });

    panel.open();
    const nameWrap = document.querySelector('[data-key="NAME"]');
    expect(nameWrap.hidden).toBe(false);

    const enabled = document.querySelector('[data-key="ENABLED"] input');
    enabled.checked = true;
    enabled.dispatchEvent(new Event('change', { bubbles: true }));
    expect(nameWrap.hidden).toBe(true);
    expect(nameWrap.disabled).toBe(true);

    enabled.checked = false;
    enabled.dispatchEvent(new Event('change', { bubbles: true }));
    const name = document.querySelector('[data-key="NAME"] input');
    name.value = '';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    expect(await panel.save()).toBe(false);
    expect(document.querySelector('[data-key="NAME"] .us-settings-error').textContent)
      .toContain('required');
    expect(panel.activeTabIndex).toBe(0);

    name.value = 'ok';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    expect(await panel.save()).toBe(true);
    panel.close();
  });

  it('applies field encode/decode conversions around storage', async () => {
    const storage = createStorage({ KEY: 'STORED' });
    const panel = await createPanel({
      title: 'Conversion',
      storage,
      closeOnSave: false,
      fields: {
        KEY: {
          type: 'text',
          default: 'default',
          decode: value => value.toLowerCase(),
          encode: value => value.toUpperCase()
        }
      }
    });

    panel.open();
    const input = document.querySelector('[data-key="KEY"] input');
    expect(input.value).toBe('stored');
    input.value = 'edited';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(await panel.save()).toBe(true);
    expect(storage.set).toHaveBeenCalledWith('KEY', 'EDITED');
    panel.close();
  });

  it('supports custom render/get/set controls and reset', async () => {
    const storage = createStorage({ CUSTOM: 'initial' });
    const panel = await createPanel({
      title: 'Custom',
      storage,
      closeOnSave: false,
      fields: {
        CUSTOM: {
          default: 'reset',
          render: field => {
            const input = document.createElement('input');
            input.type = 'text';
            input.dataset.custom = 'yes';
            input.value = field.value;
            return input;
          },
          get: element => element.value.toUpperCase(),
          set: (element, value) => { element.value = String(value).toLowerCase(); }
        }
      }
    });

    panel.open();
    const input = document.querySelector('[data-key="CUSTOM"] input');
    expect(input.value).toBe('initial');
    input.value = 'changed';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(panel.getValues().CUSTOM).toBe('CHANGED');

    await panel.reset();
    expect(input.value).toBe('reset');
    expect(storage.set).toHaveBeenCalledWith('CUSTOM', 'RESET');
    panel.close();
  });

  it('names non-labelable render fields as groups', async () => {
    const panel = await createPanel({
      title: 'Render group',
      storage: createStorage(),
      fields: {
        CUSTOM: {
          label: 'Custom editor',
          default: '',
          render: () => {
            const root = document.createElement('div');
            root.dataset.custom = 'root';
            return root;
          },
          get: () => ''
        }
      }
    });

    panel.open();
    const label = document.querySelector('[data-key="CUSTOM"] .us-settings-label');
    const control = document.querySelector('[data-key="CUSTOM"] [data-custom="root"]');
    expect(label.hasAttribute('for')).toBe(false);
    expect(control.getAttribute('role')).toBe('group');
    expect(control.getAttribute('aria-labelledby')).toBe(label.id);
    panel.close();
  });

  it('does not treat reordered object keys as an unsaved change', async () => {
    const panel = await createPanel({
      title: 'Object values',
      storage: createStorage({ OPTIONS: { b: 2, a: 1 } }),
      fields: {
        OPTIONS: {
          default: { a: 1, b: 2 },
          render: () => document.createElement('span'),
          get: () => ({ b: 2, a: 1 })
        }
      }
    });

    panel.open();
    expect(dispatchBeforeUnload()).toBe(false);
    panel.close();
  });

  it('opens directly on a requested tab', async () => {
    const panel = await createPanel({
      title: 'Tabs',
      storage: createStorage(),
      fields: {
        A: { type: 'text', default: '', tab: 'First' },
        B: { type: 'text', default: '', tab: 'Second' }
      }
    });

    panel.open('Second');
    const tabs = [...document.querySelectorAll('.us-settings-tab')];
    expect(panel.activeTabIndex).toBe(1);
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(document.querySelectorAll('.us-settings-pane')[1].hidden).toBe(false);
    panel.close();
  });

  it('resolves text factories and refreshes them in place', async () => {
    let language = 'en';
    const panel = await createPanel({
      title: () => language === 'en' ? 'Settings' : '設定',
      labels: {
        save: () => language === 'en' ? 'Save' : '保存',
        cancel: () => language === 'en' ? 'Cancel' : 'キャンセル'
      },
      storage: createStorage(),
      closeOnSave: false,
      fields: {
        MODE: {
          type: 'select',
          label: () => language === 'en' ? 'Mode' : 'モード',
          default: 'prod',
          options: {
            prod: () => language === 'en' ? 'Production' : '本番',
            debug: () => language === 'en' ? 'Debug' : 'デバッグ'
          }
        }
      }
    });

    panel.open();
    expect(document.querySelector('.us-settings-title').textContent).toBe('Settings');
    expect(document.querySelector('[data-key="MODE"] .us-settings-label').textContent).toBe('Mode');
    expect(document.querySelector('[data-key="MODE"] option').textContent).toBe('Production');

    language = 'ja';
    panel.refreshText();
    expect(document.querySelector('.us-settings-title').textContent).toBe('設定');
    expect(document.querySelector('[data-key="MODE"] .us-settings-label').textContent).toBe('モード');
    expect(document.querySelector('[data-key="MODE"] option').textContent).toBe('本番');
    expect(document.querySelector('.us-settings-button').textContent).toBe('キャンセル');
    expect(document.querySelector('.us-settings-button-primary').textContent).toBe('保存');
    panel.close();
  });

  it('refreshes translated tab and section labels', async () => {
    let language = 'en';
    const panel = await createPanel({
      title: 'Labels',
      tabLabels: {
        general: () => language === 'en' ? 'General' : '一般',
        advanced: () => language === 'en' ? 'Advanced' : '詳細'
      },
      sectionLabels: {
        main: () => language === 'en' ? 'Main' : 'メイン'
      },
      storage: createStorage(),
      fields: {
        A: { type: 'text', default: '', tab: 'general', section: 'main' },
        B: { type: 'text', default: '', tab: 'advanced', section: 'main' }
      }
    });

    panel.open();
    expect([...document.querySelectorAll('.us-settings-tab')].map(tab => tab.textContent))
      .toEqual(['General', 'Advanced']);
    expect(document.querySelector('.us-settings-section-title').textContent).toBe('Main');

    language = 'ja';
    panel.refreshText();
    expect([...document.querySelectorAll('.us-settings-tab')].map(tab => tab.textContent))
      .toEqual(['一般', '詳細']);
    expect(document.querySelector('.us-settings-section-title').textContent).toBe('メイン');
    panel.close();
  });

  it('refreshes function footer content without duplicating it', async () => {
    let language = 'en';
    const panel = await createPanel({
      title: 'Footer',
      storage: createStorage(),
      footerContent: () => {
        const node = document.createElement('span');
        node.className = 'fixture-footer';
        node.textContent = language === 'en' ? 'Local time' : '現地時間';
        return node;
      },
      fields: {
        VALUE: { type: 'text', default: 'value' }
      }
    });

    panel.open();
    expect(document.querySelectorAll('.fixture-footer')).toHaveLength(1);
    expect(document.querySelector('.fixture-footer').textContent).toBe('Local time');

    language = 'ja';
    panel.refreshText();
    expect(document.querySelectorAll('.fixture-footer')).toHaveLength(1);
    expect(document.querySelector('.fixture-footer').textContent).toBe('現地時間');
    expect(document.querySelector('.us-settings-button-primary').textContent).toBe('Save');
    panel.close();
  });

  it('shows a reload notice after saving when reloadOnSave is set', async () => {
    const panel = await createPanel({
      title: 'Notice',
      storage: createStorage({ NAME: 'before' }),
      reloadOnSave: true,
      fields: {
        NAME: { type: 'text', default: 'before' }
      }
    });

    panel.open();
    const input = document.querySelector('[data-key="NAME"] input');
    input.value = 'after';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    const saving = panel.save();
    await new Promise(resolve => setTimeout(resolve, 0));
    const alert = document.querySelector('.us-alert');
    expect(alert).not.toBeNull();
    expect(alert.querySelector('.us-alert-title').textContent).toBe('Settings saved');
    expect(alert.querySelector('.us-alert-message').textContent)
      .toBe('Reload the page to apply your changes.');
    expect(panel.isOpen).toBe(false);

    alert.querySelector('.us-settings-button-primary').click();
    expect(await saving).toBe(true);
    expect(document.querySelector('.us-alert')).toBeNull();
  });

  it('supports class aliases, field ids, footer content, and reset hooks', async () => {
    const onBeforeReset = vi.fn(() => true);
    const onReset = vi.fn();
    const footer = document.createElement('button');
    footer.textContent = 'Reload';
    const panel = await createPanel({
      title: 'Aliases',
      storage: createStorage({ VALUE: 'before' }),
      classes: {
        dialog: 'legacy-panel',
        field: 'legacy-field',
        control: 'legacy-control',
        primary: 'legacy-primary'
      },
      fieldId: key => key,
      showReset: true,
      footerContent: () => footer,
      onBeforeReset,
      onReset,
      fields: {
        VALUE: { type: 'text', default: 'before' }
      }
    });

    panel.open();
    expect(document.querySelector('dialog.legacy-panel')).not.toBeNull();
    expect(document.querySelector('[data-key="VALUE"]').classList).toContain('legacy-field');
    expect(document.querySelector('#VALUE').classList).toContain('legacy-control');
    const actions = document.querySelector('.us-settings-actions');
    expect(actions.firstElementChild).toBe(footer);
    const primary = document.querySelector('.us-settings-button-primary');
    expect(primary.classList).toContain('legacy-primary');

    const input = document.querySelector('[data-key="VALUE"] input');
    input.value = 'after';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const reset = [...actions.querySelectorAll('button')].find(button => button.textContent === 'Reset');
    reset.click();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(onBeforeReset).toHaveBeenCalledOnce();
    expect(onReset).toHaveBeenCalledOnce();
    expect(input.value).toBe('before');
    panel.close();
  });

  it('reinitializes fields while preserving values, active tab, and calling onReinit', async () => {
    const onReinit = vi.fn();
    const fields = {
      A: { type: 'text', default: 'a', tab: 'First' },
      B: { type: 'text', default: 'b', tab: 'Second' }
    };
    const panel = await createPanel({
      title: 'Reinit',
      storage: createStorage(),
      fields,
      onReinit
    });

    panel.open();
    document.querySelectorAll('.us-settings-tab')[1].click();
    const input = document.querySelector('[data-key="B"] input');
    input.value = 'changed';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    panel.reinit({
      ...fields,
      B: { ...fields.B, label: 'Second field' }
    }, 'Reinit');
    expect(onReinit).toHaveBeenCalledOnce();
    expect(panel.activeTabIndex).toBe(1);
    expect(document.querySelector('[data-key="B"] input').value).toBe('changed');
    expect(document.querySelector('[data-key="B"] .us-settings-label').textContent)
      .toBe('Second field');
    panel.close();
  });

  it('reloads changed storage values into the open panel', async () => {
    const storage = createStorage({ VALUE: 'one' });
    const panel = await createPanel({
      title: 'Reload',
      storage,
      fields: { VALUE: { type: 'text', default: 'one' } }
    });

    panel.open();
    storage.values.set('VALUE', 'two');
    panel.reload();
    expect(document.querySelector('[data-key="VALUE"] input').value).toBe('two');
    expect(panel.hasUnsavedChanges()).toBe(false);
    panel.close();
  });

  it('uses an explicit empty value for nullable text fields', async () => {
    const panel = await createPanel({
      title: 'Nullable',
      storage: createStorage(),
      fields: {
        VALUE: { type: 'text', default: null, emptyValue: null }
      }
    });

    panel.open();
    expect(panel.get('VALUE')).toBeNull();
    expect(dispatchBeforeUnload()).toBe(false);
    panel.close();
  });

  it('reuses a cached dialog and applies pending values on reopen', async () => {
    const panel = await createPanel({
      title: 'Cached',
      storage: createStorage({ VALUE: 'stored' }),
      cacheBody: true,
      retainPending: true,
      fields: {
        VALUE: { type: 'text', default: 'stored' }
      }
    });

    panel.open();
    const dialog = panel.dialog;
    const input = document.querySelector('[data-key="VALUE"] input');
    input.value = 'pending';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    panel.close();
    expect(panel.dialog).toBeNull();

    panel.open();
    expect(panel.dialog).toBe(dialog);
    expect(document.querySelector('[data-key="VALUE"] input').value).toBe('pending');
    expect(dispatchBeforeUnload()).toBe(true);
    panel.close();
  });

  it('calls a custom setter when rendering the initial value', async () => {
    const set = vi.fn((element, value) => { element.value = String(value); });
    const panel = await createPanel({
      title: 'Custom set',
      storage: createStorage(),
      fields: {
        VALUE: {
          default: 'initial',
          render: () => document.createElement('input'),
          get: element => element.value,
          set
        }
      }
    });

    panel.open();
    expect(set).toHaveBeenCalledWith(expect.any(HTMLInputElement), 'initial', panel);
    expect(document.querySelector('[data-key="VALUE"] input').value).toBe('initial');
    panel.close();
  });

  it('prevents implicit form submission and labels each tab panel', async () => {
    const panel = await createPanel({
      title: 'Tabs',
      storage: createStorage(),
      fields: {
        A: { type: 'text', default: 'a', tab: 'First' },
        B: { type: 'text', default: 'b', tab: 'Second' }
      }
    });

    panel.open();
    const form = document.querySelector('.us-settings-form');
    const submit = new Event('submit', { cancelable: true, bubbles: true });
    form.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    expect(panel.isOpen).toBe(true);

    const tabs = [...document.querySelectorAll('[role="tab"]')];
    const panes = [...document.querySelectorAll('[role="tabpanel"]')];
    expect(panes.map(pane => pane.getAttribute('aria-labelledby')))
      .toEqual(tabs.map(tab => tab.id));
    panel.close();
  });

  it('does not switch tabs when the active tab still has a visible field', async () => {
    const panel = await createPanel({
      title: 'Visibility',
      storage: createStorage(),
      fields: {
        TOGGLE: { type: 'checkbox', default: false, tab: 'First' },
        STAY: { type: 'text', default: 'stay', tab: 'First' },
        DEP: { type: 'text', default: 'dep', tab: 'First', depends: values => !values.TOGGLE },
        OTHER: { type: 'text', default: 'other', tab: 'Second' }
      }
    });

    panel.open();
    const toggle = document.querySelector('[data-key="TOGGLE"] input');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    expect(panel.activeTabIndex).toBe(0);
    expect(document.querySelector('[data-key="DEP"]').hidden).toBe(true);
    panel.close();
  });

  it('deduplicates input and change events for one value transition', async () => {
    const onChange = vi.fn();
    const panel = await createPanel({
      title: 'Change dedupe',
      storage: createStorage(),
      onChange,
      fields: {
        TOGGLE: { type: 'checkbox', default: false },
        COUNT: { type: 'range', default: 1, min: 0, max: 10 }
      }
    });

    panel.open();
    const toggle = document.querySelector('[data-key="TOGGLE"] input');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('input', { bubbles: true }));
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onChange).toHaveBeenCalledTimes(1);

    const count = document.querySelector('[data-key="COUNT"] input');
    count.value = '5';
    count.dispatchEvent(new Event('input', { bubbles: true }));
    count.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onChange).toHaveBeenCalledTimes(2);
    panel.close();
  });

  it('ignores save:false fields for dirty state and persistence', async () => {
    const storage = createStorage();
    const panel = await createPanel({
      title: 'Ephemeral',
      storage,
      fields: {
        EPHEMERAL: { type: 'text', default: '', save: false }
      }
    });

    panel.open();
    const input = document.querySelector('[data-key="EPHEMERAL"] input');
    input.value = 'changed';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(panel.hasUnsavedChanges()).toBe(false);
    expect(await panel.save()).toBe(true);
    expect(storage.set).not.toHaveBeenCalled();
    panel.close();
  });

  it('does not mark a field without a default as dirty on first open', async () => {
    const panel = await createPanel({
      title: 'No default',
      storage: createStorage(),
      fields: {
        VALUE: { type: 'text' }
      }
    });

    panel.open();
    expect(panel.get('VALUE')).toBe('');
    expect(panel.hasUnsavedChanges()).toBe(false);
    panel.close();
  });

  it('leaves storage untouched when onBeforeSave rejects', async () => {
    const storage = createStorage();
    const onSave = vi.fn();
    const panel = await createPanel({
      title: 'Rejected save',
      storage,
      closeOnSave: false,
      onBeforeSave: () => false,
      onSave,
      fields: { VALUE: { type: 'text', default: 'before' } }
    });

    panel.open();
    const input = document.querySelector('[data-key="VALUE"] input');
    input.value = 'after';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(await panel.save()).toBe(false);
    expect(panel.isOpen).toBe(true);
    expect(storage.set).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    panel.close();
  });

  it('reports rejected saves and re-enables the save button', async () => {
    let rejectSave;
    const panel = await createPanel({
      title: 'Save failure',
      storage: createStorage(),
      closeOnSave: false,
      onBeforeSave: () => new Promise((resolve, reject) => {
        rejectSave = reject;
      }),
      fields: { VALUE: { type: 'text', default: 'before' } }
    });
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));

    panel.open();
    const save = document.querySelector('.us-settings-button-primary');
    save.click();
    await tick();
    expect(save.disabled).toBe(true);

    rejectSave(new Error('save boom'));
    await tick();
    await tick();
    expect(save.disabled).toBe(false);
    expect(panel.isOpen).toBe(true);
    expect(document.querySelector('.us-alert-message').textContent)
      .toContain('The settings could not be saved. save boom');
    document.querySelector('.us-alert .us-settings-button-primary').click();
    await tick();
    panel.close();
  });

  it('reports rejected resets from the reset button', async () => {
    const panel = await createPanel({
      title: 'Reset failure',
      storage: createStorage(),
      showReset: true,
      onBeforeReset: async () => { throw new Error('reset boom'); },
      fields: { VALUE: { type: 'text', default: 'value' } }
    });
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));

    panel.open();
    [...document.querySelectorAll('.us-settings-button')]
      .find(button => button.textContent === 'Reset')
      .click();
    await tick();
    await tick();
    expect(panel.isOpen).toBe(true);
    expect(document.querySelector('.us-alert-message').textContent)
      .toContain('The settings could not be reset. reset boom');
    document.querySelector('.us-alert .us-settings-button-primary').click();
    await tick();
    panel.close();
  });

  it('cancels reset without changing values or storage', async () => {
    const storage = createStorage();
    const onReset = vi.fn();
    const panel = await createPanel({
      title: 'Reset cancel',
      storage,
      onBeforeReset: () => false,
      onReset,
      fields: { VALUE: { type: 'text', default: 'default' } }
    });

    panel.open();
    const input = document.querySelector('[data-key="VALUE"] input');
    input.value = 'changed';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(await panel.reset()).toBe(false);
    expect(input.value).toBe('changed');
    expect(storage.set).not.toHaveBeenCalled();
    expect(onReset).not.toHaveBeenCalled();
    panel.close();
  });

  it('removes beforeunload protection when destroyed with pending edits', async () => {
    const panel = await createPanel({
      title: 'Destroy',
      storage: createStorage({ VALUE: 'stored' }),
      retainPending: true,
      fields: { VALUE: { type: 'text', default: 'stored' } }
    });

    panel.open();
    const input = document.querySelector('[data-key="VALUE"] input');
    input.value = 'pending';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    panel.close();
    expect(dispatchBeforeUnload()).toBe(true);
    panel.destroy();
    expect(dispatchBeforeUnload()).toBe(false);
  });

  it('keeps ids and dialog instances independent across panels', async () => {
    const library = await loadLibrary();
    const first = library.createSettingsPanel({
      title: 'First',
      storage: createStorage(),
      fields: { VALUE: { type: 'text', default: 'one' } }
    });
    const second = library.createSettingsPanel({
      title: 'Second',
      storage: createStorage(),
      fields: { VALUE: { type: 'text', default: 'two' } }
    });
    panels.push(first, second);

    first.open();
    second.open();
    const dialogs = [...document.querySelectorAll('dialog.us-settings')];
    expect(dialogs).toHaveLength(2);
    const ids = [...document.querySelectorAll('[data-key="VALUE"]')]
      .map(field => field.querySelector('input').id);
    expect(new Set(ids).size).toBe(2);
    first.close();
    second.close();
  });

  it('does not close when a selection ends on the backdrop', async () => {
    const panel = await createPanel({
      title: 'Backdrop selection',
      storage: createStorage(),
      fields: { VALUE: { type: 'text', default: 'value' } }
    });
    panel.open();
    const dialog = panel.dialog;
    const form = dialog.querySelector('form');

    form.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(panel.isOpen).toBe(true);

    dialog.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(panel.isOpen).toBe(false);
  });

  it('returns empty API values before the panel opens', async () => {
    const panel = await createPanel({
      title: 'Pre-open',
      storage: createStorage({ VALUE: 'stored' }),
      fields: { VALUE: { type: 'text', default: 'default' } }
    });

    expect(panel.get('VALUE')).toBeUndefined();
    expect(panel.getInitialValues()).toEqual({});
    expect(panel.getChangedKeys()).toEqual([]);
  });

  it('invokes open, save, and close hooks in order', async () => {
    const calls = [];
    const panel = await createPanel({
      title: 'Hooks',
      storage: createStorage(),
      onOpen: () => calls.push('open'),
      onSave: () => calls.push('save'),
      onClose: payload => calls.push(`close:${payload.saved}`),
      fields: { VALUE: { type: 'text', default: 'value' } }
    });

    panel.open();
    await panel.save();
    expect(calls).toEqual(['open', 'save', 'close:true']);
  });

  it('refreshes footer fragments without duplicating children', async () => {
    let label = 'first';
    const panel = await createPanel({
      title: 'Footer fragment',
      storage: createStorage(),
      footerContent: () => {
        const fragment = document.createDocumentFragment();
        const node = document.createElement('span');
        node.className = 'fixture-fragment-footer';
        node.textContent = label;
        fragment.append(node);
        return fragment;
      },
      fields: { VALUE: { type: 'text', default: 'value' } }
    });

    panel.open();
    expect(document.querySelectorAll('.fixture-fragment-footer')).toHaveLength(1);
    label = 'second';
    panel.refreshText();
    expect(document.querySelectorAll('.fixture-fragment-footer')).toHaveLength(1);
    expect(document.querySelector('.fixture-fragment-footer').textContent).toBe('second');
    panel.close();
  });

  it('settles the open promise once', async () => {
    const panel = await createPanel({
      title: 'Promise',
      storage: createStorage(),
      fields: { VALUE: { type: 'text', default: 'value' } }
    });

    let resolved = 0;
    panel.open().then(() => { resolved += 1; });
    panel.close();
    await new Promise(resolve => setTimeout(resolve, 0));
    panel.close();
    expect(resolved).toBe(1);
  });

  it('exposes initial values, changed keys, and programmatic setting', async () => {
    const panel = await createPanel({
      title: 'Values',
      storage: createStorage(),
      fields: {
        A: { type: 'text', default: 'a' },
        B: { type: 'text', default: 'b' }
      }
    });

    panel.open();
    expect(panel.getInitialValues()).toEqual({ A: 'a', B: 'b' });
    expect(panel.getChangedKeys()).toEqual([]);
    expect(panel.set('A', 'changed')).toBe(true);
    expect(panel.getValues()).toEqual({ A: 'changed', B: 'b' });
    expect(panel.getInitialValues()).toEqual({ A: 'a', B: 'b' });
    expect(panel.getChangedKeys()).toEqual(['A']);
    panel.close();
  });

  it('provides alert and confirm primitives with panel labels', async () => {
    const library = await loadLibrary();
    const alerting = library.alert({
      title: 'Notice',
      message: 'Body',
      okLabel: 'Dismiss'
    });
    const alert = document.querySelector('.us-alert');
    expect(alert.querySelector('.us-alert-title').textContent).toBe('Notice');
    expect(alert.querySelector('.us-alert-message').textContent).toBe('Body');
    expect(alert.querySelector('.us-alert-actions button').textContent).toBe('Dismiss');
    alert.querySelector('.us-settings-button-primary').click();
    expect(await alerting).toBe(true);
    expect(document.querySelector('.us-alert')).toBeNull();

    const confirming = library.confirm({
      title: 'Confirm',
      message: 'Proceed?',
      okLabel: 'Yes',
      cancelLabel: 'No'
    });
    const confirm = document.querySelector('.us-alert');
    const cancel = confirm.querySelector('.us-alert-actions button');
    expect(cancel.textContent).toBe('No');
    cancel.click();
    expect(await confirming).toBe(false);
  });
});

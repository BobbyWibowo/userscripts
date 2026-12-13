/**
 * UserscriptSettings 0.1.11
 *
 * Shared, storage-agnostic settings dialog for Tampermonkey userscripts.
 * Loaded as a classic script; exposes globalThis.UserscriptSettings.
 *
 *   const panel = UserscriptSettings.createSettingsPanel({
 *     title: 'Settings',
 *     storage: {
 *       get: (key, fallback) => GM_getValue(key, fallback),
 *       set: (key, value) => GM_setValue(key, value)
 *     },
 *     fields: {
 *       MODE: { type: 'select', default: 'PROD', options: { PROD: 'Production', DEV: 'Debug' } }
 *     }
 *   });
 *   GM_registerMenuCommand('Settings', () => panel.open());
 *
 * Field options: type, label, default, tab, section, row, description,
 * placeholder, required, disabled, readOnly, options, min, max, step, rows,
 * attrs, depends(values), validate(value, values), decode, encode, render,
 * get, set, and save. Text values such as title, labels, field.label, option
 * labels, and saveNotice may also be functions that receive the panel, so a
 * host can resolve translations at render time and call panel.refreshText()
 * after changing locale. field.description receives (values, panel).
 * refreshText also re-evaluates a function footerContent so localized footer
 * text follows the new locale.
 *
 * Set reloadOnSave to show the built-in reload notice after a successful save.
 * The optional height (any CSS length) and width overrides the default panel
 * dimensions. UserscriptSettings.alert() and UserscriptSettings.confirm()
 * expose the same lightweight dialog primitives for host-specific messages.
 *
 * Styles are injected through GM_addStyle when the manager exposes it, with a
 * guarded <style> element fallback for contexts without that API. The classes
 * option only adds legacy class aliases; it does not recreate a legacy DOM
 * structure, so host CSS should target the documented library classes.
 *
 * Other options include field-specific emptyValue, classes for legacy class
 * aliases, fieldId for host-defined control ids, showReset/footerContent,
 * discardOnCancel, onBeforeCancel, cacheBody for reusing an unchanged dialog
 * tree, and onOpen/onReinit/onClose/onSave/onReset hooks. When
 * discardOnCancel is enabled, Cancel prompts through onBeforeCancel and clears
 * pending edits while X, backdrop, and Escape keep retainPending semantics.
 * Panel methods include open, close, cancel, save, reset, reload, reinit,
 * refreshText, getValues, getInitialValues, getChangedKeys, and set. Value
 * queries return empty or undefined values before the panel is opened.
 */
/* global GM_addStyle */
(function (root) {
  'use strict';

  if (root.UserscriptSettings) return;

  const VERSION = '0.1.12';
  const managerAddStyle = typeof GM_addStyle === 'function'
    ? GM_addStyle
    : typeof root.GM_addStyle === 'function' ? root.GM_addStyle : null;
  let uid = 0;

  const cloneValue = value => {
    if (value === null || typeof value !== 'object') return value;
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  };

  const stableJson = value => {
    if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map(key =>
        `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
  };

  const css = /*css*/`
  /** USERSCTIPT SETTINGS PANEL **/
  .us-settings {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    width: var(--us-settings-width, min(780px, 96vw));
    max-width: 96vw;
    height: var(--us-settings-height, min(80vh, 720px));
    max-height: 92vh;
    margin: auto;
    padding: 0;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: CanvasText;
    color-scheme: light dark;
  }
  .us-settings::backdrop {
    background: rgb(0 0 0 / 0.55);
  }
  .us-settings-form {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    max-height: 100%;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
    border-radius: 12px;
    background: Canvas;
    box-shadow: 0 18px 60px rgb(0 0 0 / 0.38);
  }
  .us-settings-header,
  .us-settings-actions {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 8px;
    padding: 12px 16px;
    background: color-mix(in srgb, CanvasText 5%, Canvas);
  }
  .us-settings-header {
    border-bottom: 1px solid color-mix(in srgb, CanvasText 14%, transparent);
  }
  .us-settings-title {
    flex: 1;
    min-width: 0;
    margin: 0;
    font: 600 16px/1.3 system-ui, sans-serif;
  }
  .us-settings-close {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: inherit;
    line-height: 0;
    cursor: pointer;
  }
  .us-settings-close:hover {
    border-color: color-mix(in srgb, CanvasText 18%, transparent);
    background: color-mix(in srgb, CanvasText 8%, Canvas);
  }
  .us-settings-close svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-width: 1.75;
  }
  .us-settings-tabs {
    display: flex;
    flex: 0 0 auto;
    gap: 2px;
    padding: 0 12px;
    overflow-x: auto;
    border-bottom: 1px solid color-mix(in srgb, CanvasText 14%, transparent);
    background: Canvas;
  }
  .us-settings-tab {
    flex: 0 0 auto;
    padding: 10px 12px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: transparent;
    color: color-mix(in srgb, CanvasText 68%, transparent);
    font: 500 14px/1.2 system-ui, sans-serif;
    cursor: pointer;
  }
  .us-settings-tab[aria-selected="true"] {
    border-bottom-color: var(--us-settings-accent, #0096fa);
    color: CanvasText;
  }
  .us-settings-tab:focus-visible,
  .us-settings-close:focus-visible,
  .us-settings-button:focus-visible,
  .us-settings-field :is(input, select, textarea, button, [tabindex]):focus-visible {
    outline: 2px solid var(--us-settings-accent, #0096fa);
    outline-offset: 2px;
  }
  .us-settings-body {
    flex: 1 1 auto;
    min-height: 0;
    padding: 16px;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .us-settings-pane[hidden] {
    display: none;
  }
  .us-settings-pane {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .us-settings-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .us-settings-section-title {
    margin: 0;
    color: color-mix(in srgb, CanvasText 62%, transparent);
    font: 600 12px/1.3 system-ui, sans-serif;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .us-settings-row {
    display: grid;
    grid-template-columns: repeat(var(--us-settings-row-columns, 3), minmax(0, 1fr));
    gap: 10px;
  }
  .us-settings-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .us-settings-field[hidden] {
    display: none;
  }
  .us-settings-label {
    color: color-mix(in srgb, CanvasText 78%, transparent);
    font: 500 14px/1.3 system-ui, sans-serif;
  }
  .us-settings-field :is(input:not([type="checkbox"]), select, textarea) {
    width: 100%;
    min-height: 34px;
    box-sizing: border-box;
    padding: 6px 8px;
    border: 1px solid color-mix(in srgb, CanvasText 22%, transparent);
    border-radius: 6px;
    background: Canvas;
    color: CanvasText;
    font: 400 14px/1.35 system-ui, sans-serif;
  }
  .us-settings-field textarea {
    resize: vertical;
  }
  .us-settings-field input[type="checkbox"] {
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--us-settings-accent, #0096fa);
  }
  .us-settings-check {
    display: flex;
    align-items: center;
    gap: 7px;
    min-height: 34px;
    color: color-mix(in srgb, CanvasText 82%, transparent);
    font: 400 14px/1.35 system-ui, sans-serif;
  }
  .us-settings-description {
    color: color-mix(in srgb, CanvasText 62%, transparent);
    font: 400 13px/1.4 system-ui, sans-serif;
  }
  .us-settings-error {
    color: #d33;
    font: 500 13px/1.35 system-ui, sans-serif;
  }
  .us-settings-error:empty {
    display: none;
  }
  .us-settings-field[data-invalid="true"] :is(input, select, textarea) {
    border-color: #d33;
  }
  .us-settings-actions {
    justify-content: flex-end;
    border-top: 1px solid color-mix(in srgb, CanvasText 14%, transparent);
  }
  .us-settings-button {
    min-height: 34px;
    padding: 6px 14px;
    border: 1px solid color-mix(in srgb, CanvasText 22%, transparent);
    border-radius: 6px;
    background: Canvas;
    color: CanvasText;
    font: 600 14px/1.2 system-ui, sans-serif;
    cursor: pointer;
  }
  .us-settings-button:hover {
    background: color-mix(in srgb, CanvasText 7%, Canvas);
  }
  .us-settings-button-primary {
    border-color: var(--us-settings-accent, #0096fa);
    background: var(--us-settings-accent, #0096fa);
    color: #fff;
  }
  .us-settings-button-primary:hover {
    filter: brightness(1.06);
  }
  .us-settings-button:disabled {
    cursor: default;
    opacity: 0.55;
  }
  .us-alert {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    width: min(430px, 92vw);
    margin: auto;
    padding: 0;
    border: 0;
    background: transparent;
    color: CanvasText;
    color-scheme: light dark;
  }
  .us-alert::backdrop {
    background: rgb(0 0 0 / 0.55);
  }
  .us-alert-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px;
    border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
    border-radius: 12px;
    background: Canvas;
    box-shadow: 0 18px 60px rgb(0 0 0 / 0.38);
  }
  .us-alert-title {
    margin: 0;
    font: 600 16px/1.3 system-ui, sans-serif;
  }
  .us-alert-message {
    color: color-mix(in srgb, CanvasText 78%, transparent);
    font: 400 14px/1.45 system-ui, sans-serif;
    white-space: pre-line;
  }
  .us-alert-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 2px;
  }
  @media (max-width: 600px) {
    .us-settings {
      width: 100vw;
      max-width: 100vw;
      height: 100dvh;
      max-height: 100dvh;
      border-radius: 0;
    }
    .us-settings-form {
      height: 100%;
      max-height: 100%;
      border-radius: 0;
    }
    .us-settings-row {
      grid-template-columns: 1fr;
    }
    .us-settings-field :is(input:not([type="checkbox"]), select, textarea) {
      min-height: 44px;
    }
    .us-settings-check,
    .us-settings-button,
    .us-settings-close {
      min-height: 44px;
    }
  }
  `;

  let stylesInstalled = false;

  const ensureStyles = () => {
    if (stylesInstalled) return;
    if (managerAddStyle) {
      try {
        const style = managerAddStyle(css);
        if (style && typeof style.setAttribute === 'function') {
          style.setAttribute('data-userscript-settings', '');
        }
        stylesInstalled = true;
        return;
      } catch {
        // Managers may reject injected CSS under a strict page policy.
      }
    }
    const style = document.createElement('style');
    style.dataset.userscriptSettings = '';
    style.textContent = css;
    if (document.head) document.head.append(style);
    else document.documentElement.append(style);
    stylesInstalled = true;
  };

  const makeElement = (tag, props = {}, children = []) => {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') element.className = value;
      else if (key === 'text') element.textContent = value;
      else if (key === 'dataset') Object.assign(element.dataset, value);
      else if (key === 'style') Object.assign(element.style, value);
      else if (key in element) element[key] = value;
      else element.setAttribute(key, value);
    }
    for (const child of [].concat(children)) {
      if (child == null) continue;
      element.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return element;
  };

  const makeCloseIcon = () => {
    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(namespace, 'path');
    path.setAttribute('d', 'M4 4l8 8M12 4l-8 8');
    svg.append(path);
    return svg;
  };

  const defaultLabels = {
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    reset: 'Reset',
    ok: 'OK',
    saved: 'Settings saved',
    saveNotice: 'Reload the page to apply your changes.',
    notice: 'Notice',
    confirm: 'Confirm',
    error: 'Settings error',
    saveError: 'The settings could not be saved.',
    resetError: 'The settings could not be reset.',
    cancelError: 'The settings could not be closed.'
  };

  const resolveText = (value, panel) =>
    typeof value === 'function' ? value(panel) : value ?? '';

  const valueFromControl = (state, panel) => {
    const { field, control } = state;
    if (field.get) return field.get(control, panel);
    if (field.render && !field.get) return state.value;
    if (field.type === 'checkbox') return control.checked;
    if (field.type === 'number' || field.type === 'range') {
      return control.value === '' ? null : control.valueAsNumber;
    }
    if (field.type === 'select') return control.value;
    if (field.type === 'text' || field.type === 'textarea' || !field.type) {
      if (control.value === '' && Object.hasOwn(field, 'emptyValue')) {
        return field.emptyValue;
      }
    }
    return control.value;
  };

  const writeControl = (state, value, panel) => {
    const { field, control } = state;
    if (field.set) {
      field.set(control, value, panel);
      return;
    }
    if (field.type === 'checkbox') control.checked = Boolean(value);
    else control.value = value == null ? '' : String(value);
  };

  const fieldOptions = options => {
    if (Array.isArray(options)) {
      return options.map(value => ({ value, label: value }));
    }
    return Object.entries(options || {}).map(([value, label]) => ({ value, label }));
  };

  // Apply author-declared attributes (spellcheck, autocomplete, inputmode...) to
  // any generated control. Nullish values are skipped; library-managed props
  // (id, class, type, value) are assigned afterwards and therefore win.
  const applyFieldAttrs = (control, field) => {
    for (const [name, value] of Object.entries(field.attrs || {})) {
      if (value != null) control.setAttribute(name, value);
    }
  };

  class SettingsPanel {
    constructor (options = {}) {
      if (!options.storage || typeof options.storage.get !== 'function' ||
        typeof options.storage.set !== 'function') {
        throw new TypeError('SettingsPanel requires a storage adapter with get() and set().');
      }
      this._options = options;
      this._uid = ++uid;
      this._fields = options.fields || {};
      this._storage = options.storage;
      this._labels = { ...defaultLabels, ...(options.labels || {}) };
      this._classes = options.classes || {};
      this._tabLabels = options.tabLabels || {};
      this._sectionLabels = options.sectionLabels || {};
      this._sectionNodes = [];
      this._retainPending = Boolean(options.retainPending);
      this._discardOnCancel = Boolean(options.discardOnCancel);
      this._canceling = false;
      this._reloadOnSave = Boolean(options.reloadOnSave);
      this._saveNotice = options.saveNotice;
      this._showReset = Boolean(options.showReset);
      this._footerContent = options.footerContent;
      this._footerHost = null;
      this._footerNodes = [];
      this._cacheBody = Boolean(options.cacheBody);
      this._cachedDialog = null;
      this._title = options.title || '';
      this._width = options.width || null;
      this._height = options.height || null;
      this._accent = options.accent || null;
      this._dialog = null;
      this._form = null;
      this._body = null;
      this._titleElement = null;
      this._closeButton = null;
      this._saveButton = null;
      this._cancelButton = null;
      this._tabs = [];
      this._states = new Map();
      this._activeTab = 0;
      this._baseline = {};
      this._baselineValues = {};
      this._stored = {};
      this._pending = null;
      this._resolveOpen = null;
      this._destroyed = false;
      this._returnFocus = null;
      this._boundUnload = event => {
        if (!this._hasUnsavedChanges()) return;
        event.preventDefault();
        event.returnValue = '';
      };
      window.addEventListener('beforeunload', this._boundUnload);
      ensureStyles();
    }

    get isOpen () {
      return Boolean(this._dialog && this._dialog.open);
    }

    get title () {
      return this._title;
    }

    get dialog () {
      return this._dialog;
    }

    get form () {
      return this._form;
    }

    get body () {
      return this._body;
    }

    get activeTabIndex () {
      return this._activeTab;
    }

    get tabNames () {
      return this._tabs.map(tab => tab.name);
    }

    hasUnsavedChanges () {
      return this._hasUnsavedChanges();
    }

    setAttribute (name, value) {
      this._dialog?.setAttribute(name, value);
      this._form?.setAttribute(name, value);
    }

    _defaultEditor (field) {
      return field.decode ? field.decode(field.default, field, this) : cloneValue(field.default);
    }

    _decode (field, stored) {
      return field.decode ? field.decode(stored, field, this) : stored;
    }

    _encode (field, value, previous) {
      return field.encode ? field.encode(value, previous, field, this) : value;
    }

    _load () {
      this._states.clear();
      this._baseline = {};
      this._baselineValues = {};
      this._stored = {};
      for (const [key, field] of Object.entries(this._fields)) {
        const stored = field.save === false
          ? undefined
          : this._storage.get(key, field.default);
        const defaultValue = this._defaultEditor(field);
        const value = stored === undefined
          ? cloneValue(defaultValue)
          : cloneValue(this._decode(field, stored));
        const pending = this._pending && Object.hasOwn(this._pending, key)
          ? this._pending[key]
          : value;
        this._stored[key] = stored === undefined ? cloneValue(field.default) : stored;
        this._baseline[key] = stableJson(value);
        this._baselineValues[key] = value;
        this._states.set(key, { field, key, value: pending, pending });
      }
      for (const state of this._states.values()) {
        state.value = state.pending;
      }
    }

    _values () {
      return this._currentValues() ?? {};
    }

    _currentValues () {
      const canReadControls = this._dialog && !this._dialog._usClosing && this._states.size;
      if (canReadControls) {
        const values = {};
        for (const [key, state] of this._states) {
          values[key] = valueFromControl(state, this);
        }
        return values;
      }
      if (this._pending) return this._pending;
      if (Object.keys(this._baseline).length) return cloneValue(this._baselineValues);
      return null;
    }

    _rebaseVisibleValues () {
      for (const state of this._states.values()) {
        if (this._pending && Object.hasOwn(this._pending, state.key)) continue;
        const value = valueFromControl(state, this);
        state.value = cloneValue(value);
        this._baseline[state.key] = stableJson(value);
        this._baselineValues[state.key] = cloneValue(value);
      }
    }

    _hasUnsavedChanges () {
      const values = this._currentValues();
      if (!values) return false;
      return Object.entries(this._baseline).some(([key, baseline]) =>
        this._fields[key]?.save !== false && stableJson(values[key]) !== baseline);
    }

    _text (value) {
      return resolveText(value, this);
    }

    _class (name, base = '') {
      return [base, this._classes[name]].filter(Boolean).join(' ');
    }

    _fieldLabel (field, key) {
      return field.label == null ? key : this._text(field.label);
    }

    _tabText (name) {
      return this._text(this._tabLabels[name] ?? name);
    }

    _sectionText (key) {
      return this._text(this._sectionLabels[key] ?? key);
    }

    _setFieldError (state, message) {
      state.error.textContent = message || '';
      state.wrap.dataset.invalid = message ? 'true' : 'false';
      const control = state.control;
      if (!control) return;
      if (message) {
        control.setAttribute('aria-invalid', 'true');
        control.setAttribute('aria-describedby', state.error.id);
      } else {
        control.removeAttribute('aria-invalid');
        if (control.getAttribute('aria-describedby') === state.error.id) {
          control.removeAttribute('aria-describedby');
        }
      }
    }

    _refreshDescriptions () {
      const values = this._values();
      for (const state of this._states.values()) {
        if (!state.desc) continue;
        state.desc.textContent = typeof state.field.description === 'function'
          ? state.field.description(values, this)
          : state.field.description || '';
      }
    }

    _renderFooterContent () {
      for (const node of this._footerNodes) node.remove();
      this._footerNodes = [];
      if (!this._footerHost || !this._footerContent) return;
      const content = this._footerContent(this);
      if (!content) return;
      const rawNodes = [].concat(content).flatMap(node =>
        node && node.nodeType === 11 ? [...node.childNodes] : [node]);
      this._footerNodes = rawNodes.map(node =>
        node && typeof node === 'object' && typeof node.nodeType === 'number'
          ? node
          : document.createTextNode(String(node)));
      this._footerHost.prepend(...this._footerNodes);
    }

    refreshText () {
      if (!this.isOpen) return;
      this._titleElement.textContent = this._text(this._title);
      this._closeButton.setAttribute('aria-label', this._text(this._labels.close));
      this._closeButton.title = this._text(this._labels.close);
      this._cancelButton.textContent = this._text(this._labels.cancel);
      if (this._resetButton) this._resetButton.textContent = this._text(this._labels.reset);
      this._saveButton.textContent = this._text(this._labels.save);
      for (const tab of this._tabs) {
        if (tab.button) tab.button.textContent = this._tabText(tab.name);
      }
      for (const section of this._sectionNodes) {
        section.node.textContent = this._sectionText(section.key);
      }
      for (const state of this._states.values()) {
        if (state.labelNode) state.labelNode.textContent = this._fieldLabel(state.field, state.key);
        for (const option of state.optionNodes || []) {
          option.element.textContent = this._text(option.label);
        }
      }
      this._refreshDescriptions();
      this._renderFooterContent();
    }

    _refreshVisibility () {
      const values = this._values();
      let activeVisible = false;
      for (const state of this._states.values()) {
        const visible = !state.field.depends || Boolean(state.field.depends(values, this));
        state.wrap.hidden = !visible;
        state.wrap.disabled = !visible || Boolean(state.field.disabled);
        if (visible && state.tabIndex === this._activeTab) activeVisible = true;
      }
      if (!activeVisible) {
        const next = this._tabs.findIndex((tab, index) =>
          index !== this._activeTab && tab.fields.some(key => !this._states.get(key).wrap.hidden));
        if (next >= 0) this._activateTab(next);
      }
    }

    _notifyChange (key, value) {
      this._refreshDescriptions();
      this._refreshVisibility();
      this._options.onChange?.(key, value, this);
    }

    _activateTab (index, focus = false) {
      if (!this._tabs.length) return;
      const safe = Math.max(0, Math.min(index, this._tabs.length - 1));
      this._activeTab = safe;
      for (const [tabIndex, tab] of this._tabs.entries()) {
        const active = tabIndex === safe;
        if (tab.button) {
          tab.button.setAttribute('aria-selected', String(active));
          tab.button.tabIndex = active ? 0 : -1;
        }
        tab.pane.hidden = !active;
      }
      if (focus) this._tabs[safe].button?.focus();
    }

    _tokenizeTabs () {
      const names = [];
      for (const field of Object.values(this._fields)) {
        if (!field.tab || names.includes(field.tab)) continue;
        names.push(field.tab);
      }
      return names;
    }

    _makeControl (state, id) {
      const { field, value } = state;
      if (field.render) {
        const control = field.render({
          ...field,
          key: state.key,
          value,
          panel: this
        });
        if (!control.id) control.id = id;
        return control;
      }
      const type = field.type || 'text';
      const controlClass = this._class('control');
      if (type === 'textarea') {
        const control = makeElement('textarea', {
          id,
          class: controlClass,
          rows: field.rows || 3,
          placeholder: field.placeholder || '',
          required: Boolean(field.required),
          readOnly: Boolean(field.readOnly),
          disabled: Boolean(field.disabled)
        });
        applyFieldAttrs(control, field);
        control.value = value == null ? '' : String(value);
        return control;
      }
      if (type === 'select') {
        const control = makeElement('select', {
          id,
          class: controlClass,
          required: Boolean(field.required),
          disabled: Boolean(field.disabled)
        });
        applyFieldAttrs(control, field);
        state.optionNodes = [];
        for (const option of fieldOptions(field.options)) {
          const optionElement = makeElement('option', {
            value: option.value,
            text: resolveText(option.label, this)
          });
          state.optionNodes.push({ element: optionElement, label: option.label });
          control.append(optionElement);
        }
        control.value = value == null ? '' : String(value);
        return control;
      }
      const inputType = type === 'checkbox'
        ? 'checkbox'
        : type === 'number' || type === 'range'
          ? type
          : type === 'color' ? 'color' : type;
      const control = makeElement('input', {
        id,
        class: controlClass,
        type: inputType,
        placeholder: field.placeholder || '',
        required: Boolean(field.required),
        readOnly: Boolean(field.readOnly),
        disabled: Boolean(field.disabled)
      });
      applyFieldAttrs(control, field);
      if (field.min != null && inputType !== 'color') control.min = field.min;
      if (field.max != null && inputType !== 'color') control.max = field.max;
      if (field.step != null) control.step = field.step;
      if (inputType === 'checkbox') control.checked = Boolean(value);
      else control.value = value == null ? '' : String(value);
      return control;
    }

    _makeField (state) {
      const { field, key } = state;
      const id = this._options.fieldId?.(key) || `us-settings-field-${this._uid}-${key}`;
      const wrap = makeElement('fieldset', {
        class: this._class('field', 'us-settings-field'),
        dataset: { key }
      });
      const control = this._makeControl(state, id);
      state.control = control;
      if (field.set) field.set(control, state.value, this);
      state.wrap = wrap;
      state.tabIndex = this._tabIndexFor(key);
      if (field.description) {
        state.desc = makeElement('div', {
          class: this._class('description', 'us-settings-description')
        });
        state.desc.textContent = typeof field.description === 'function'
          ? field.description(this._values(), this)
          : field.description;
      }
      state.error = makeElement('div', {
        id: `us-settings-error-${this._uid}-${key}`,
        class: this._class('error', 'us-settings-error'),
        role: 'alert'
      });
      const labelFor = typeof field.labelFor === 'function'
        ? field.labelFor(control, this)
        : field.labelFor;
      const labelable = control?.matches?.(
        'button, input:not([type="hidden"]), select, textarea, meter, output, progress'
      );
      if ((field.type || 'text') === 'checkbox' && !field.render) {
        const label = makeElement('label', {
          class: this._class('checkbox', 'us-settings-check')
        });
        state.labelNode = makeElement('span');
        state.labelNode.textContent = this._fieldLabel(field, key);
        label.append(control, state.labelNode);
        wrap.append(label);
      } else {
        const labelId = `us-settings-label-${this._uid}-${key}`;
        const label = makeElement('label', {
          class: this._class('label', 'us-settings-label')
        });
        if (labelFor || labelable) {
          label.htmlFor = labelFor || control.id || id;
        } else {
          label.id = labelId;
          if (!control.hasAttribute('role')) control.setAttribute('role', 'group');
          control.setAttribute('aria-labelledby', [
            labelId,
            control.getAttribute('aria-labelledby')
          ].filter(Boolean).join(' '));
        }
        label.textContent = this._fieldLabel(field, key);
        state.labelNode = label;
        wrap.append(label, control);
      }
      if (state.desc) wrap.append(state.desc);
      wrap.append(state.error);
      wrap.disabled = Boolean(field.disabled);
      return wrap;
    }

    _tabIndexFor (key) {
      const field = this._fields[key];
      if (!field.tab) return 0;
      return Math.max(0, this._tabNames.indexOf(field.tab));
    }

    _build () {
      this._tabs = [];
      this._sectionNodes = [];
      this._tabNames = this._tokenizeTabs();
      const titleId = `us-settings-title-${this._uid}`;
      const dialog = makeElement('dialog', {
        class: this._class('dialog', 'us-settings'),
        'aria-labelledby': titleId
      });
      if (this._width) dialog.style.setProperty('--us-settings-width', this._width);
      if (this._height) dialog.style.setProperty('--us-settings-height', this._height);
      if (this._accent) dialog.style.setProperty('--us-settings-accent', this._accent);
      const form = makeElement('form', {
        class: this._class('form', 'us-settings-form')
      });
      const title = makeElement('h2', {
        id: titleId,
        class: this._class('title', 'us-settings-title'),
        text: this._text(this._title)
      });
      const closeButton = makeElement('button', {
        type: 'button',
        class: this._class('close', 'us-settings-close')
      });
      closeButton.append(makeCloseIcon());
      closeButton.setAttribute('aria-label', this._text(this._labels.close));
      closeButton.title = this._text(this._labels.close);
      closeButton.addEventListener('click', () => this.close(false));
      this._titleElement = title;
      this._closeButton = closeButton;
      form.append(makeElement('header', {
        class: this._class('header', 'us-settings-header')
      }, [title, closeButton]));

      const tabsHost = makeElement('div', {
        class: this._class('tabs', 'us-settings-tabs'),
        role: 'tablist'
      });
      const body = makeElement('div', { class: this._class('body', 'us-settings-body') });
      const tabNames = this._tabNames;
      const hasTabs = tabNames.length > 1;
      if (hasTabs) {
        for (const [index, name] of tabNames.entries()) {
          const button = makeElement('button', {
            id: `us-settings-tab-${this._uid}-${index}`,
            type: 'button',
            class: this._class('tab', 'us-settings-tab'),
            role: 'tab',
            text: this._tabText(name)
          });
          button.addEventListener('click', () => this._activateTab(index));
          button.addEventListener('keydown', event => {
            const last = tabNames.length - 1;
            let next = null;
            if (event.key === 'ArrowRight') next = index === last ? 0 : index + 1;
            else if (event.key === 'ArrowLeft') next = index === 0 ? last : index - 1;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = last;
            if (next == null) return;
            event.preventDefault();
            this._activateTab(next, true);
          });
          tabsHost.append(button);
          const pane = makeElement('section', {
            id: `us-settings-pane-${this._uid}-${index}`,
            class: this._class('pane', 'us-settings-pane'),
            role: 'tabpanel',
            'aria-labelledby': button.id
          });
          button.setAttribute('aria-controls', pane.id);
          const stateTab = { name, button, pane, fields: [] };
          this._tabs.push(stateTab);
          pane.hidden = index !== 0;
          body.append(pane);
        }
        form.append(tabsHost);
      } else {
        const pane = makeElement('section', {
          class: this._class('pane', 'us-settings-pane')
        });
        this._tabs.push({ name: tabNames[0] || '', button: null, pane, fields: [] });
        body.append(pane);
      }

      let currentTab = null;
      let currentSection = null;
      let currentRow = null;
      let sectionHost = null;
      let rowHost = null;
      for (const [key, field] of Object.entries(this._fields)) {
        const state = this._states.get(key);
        const tabIndex = hasTabs ? this._tabIndexFor(key) : 0;
        const tab = this._tabs[tabIndex] || this._tabs[0];
        tab.fields.push(key);
        if (tab !== currentTab) {
          currentTab = tab;
          currentSection = null;
          currentRow = null;
          sectionHost = null;
          rowHost = null;
        }
        if (field.section !== currentSection) {
          currentSection = field.section;
          currentRow = null;
          sectionHost = makeElement('div', {
            class: this._class('section', 'us-settings-section')
          });
          if (currentSection) {
            const sectionTitle = makeElement('h3', {
              class: this._class('sectionTitle', 'us-settings-section-title'),
              text: this._sectionText(currentSection)
            });
            this._sectionNodes.push({ key: currentSection, node: sectionTitle });
            sectionHost.append(sectionTitle);
          }
          tab.pane.append(sectionHost);
        }
        const fieldElement = this._makeField(state);
        if (field.row != null) {
          if (field.row !== currentRow) {
            currentRow = field.row;
            rowHost = makeElement('div', {
              class: this._class('row', 'us-settings-row')
            });
            sectionHost.append(rowHost);
          }
          rowHost.append(fieldElement);
        } else {
          currentRow = null;
          rowHost = null;
          sectionHost.append(fieldElement);
        }
      }

      const bodyHost = body;
      const actions = makeElement('footer', {
        class: this._class('actions', 'us-settings-actions')
      });
      const buttonClass = this._class('button', 'us-settings-button');
      const primaryClass = `${buttonClass} ${this._class('primary', 'us-settings-button-primary')}`;
      this._footerHost = actions;
      this._renderFooterContent();
      let resetButton = null;
      if (this._showReset) {
        resetButton = makeElement('button', {
          type: 'button',
          class: buttonClass,
          text: this._text(this._labels.reset)
        });
        resetButton.addEventListener('click', () => {
          this._runAction(() => this.reset(), this._labels.resetError);
        });
        actions.append(resetButton);
      }
      const cancelButton = makeElement('button', {
        type: 'button',
        class: buttonClass,
        text: this._text(this._labels.cancel)
      });
      cancelButton.addEventListener('click', () => {
        this._runAction(() => this._discardOnCancel ? this.cancel() : this.close(false),
          this._labels.cancelError);
      });
      const saveButton = makeElement('button', {
        type: 'button',
        class: primaryClass,
        text: this._text(this._labels.save)
      });
      saveButton.addEventListener('click', () => {
        this._runAction(() => this.save(), this._labels.saveError);
      });
      this._cancelButton = cancelButton;
      this._resetButton = resetButton;
      actions.append(cancelButton, saveButton);
      form.append(bodyHost, actions);
      dialog.append(form);
      form.addEventListener('submit', event => event.preventDefault());
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        this.close(false);
      });
      let backdropPointerDown = false;
      dialog.addEventListener('pointerdown', event => {
        backdropPointerDown = event.target === dialog;
      }, true);
      dialog.addEventListener('click', event => {
        const fromBackdrop = event.target === dialog && backdropPointerDown;
        backdropPointerDown = false;
        if (fromBackdrop) this.close(false);
      });
      dialog.addEventListener('pointercancel', () => {
        backdropPointerDown = false;
      });
      dialog.addEventListener('close', () => {
        if (dialog._usClosing) {
          dialog._usClosing = false;
          return;
        }
        if (this._dialog === dialog) this.close(false);
      });
      form.addEventListener('input', event => this._onEdit(event));
      form.addEventListener('change', event => this._onEdit(event));

      this._dialog = dialog;
      this._form = form;
      this._body = body;
      this._saveButton = saveButton;
      if (this._tabs.length > 1) {
        for (const [index, tab] of this._tabs.entries()) {
          tab.button.id = `us-settings-tab-${this._uid}-${index}`;
          tab.button.setAttribute('aria-controls', `us-settings-pane-${this._uid}-${index}`);
          tab.pane.id = `us-settings-pane-${this._uid}-${index}`;
        }
      }
      this._rebaseVisibleValues();
      this._activateTab(0);
      this._refreshVisibility();
      return dialog;
    }

    _onEdit (event) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const state = target.closest('[data-key]');
      if (!state) return;
      const fieldState = this._states.get(state.dataset.key);
      if (!fieldState) return;
      const value = valueFromControl(fieldState, this);
      const changed = stableJson(fieldState.value) !== stableJson(value);
      fieldState.value = value;
      this._setFieldError(fieldState, '');
      if (changed) this._notifyChange(fieldState.key, value);
    }

    _clearErrors () {
      for (const state of this._states.values()) this._setFieldError(state, '');
    }

    async _validate () {
      this._clearErrors();
      const values = this._values();
      let firstInvalid = null;
      for (const state of this._states.values()) {
        if (state.wrap.hidden || state.wrap.disabled) continue;
        const { field, control, key } = state;
        let error = '';
        if (control && typeof control.checkValidity === 'function' && !field.render) {
          if (!control.checkValidity()) error = control.validationMessage || 'Invalid value.';
        }
        if (!error && field.validate) {
          error = await field.validate(values[key], values, this) || '';
        }
        if (!error) continue;
        this._setFieldError(state, error);
        if (!firstInvalid) firstInvalid = state;
      }
      if (firstInvalid) {
        this._activateTab(firstInvalid.tabIndex);
        firstInvalid.control?.focus?.();
        return false;
      }
      return true;
    }

    _persist (values) {
      for (const [key, field] of Object.entries(this._fields)) {
        if (field.save === false) continue;
        const editorJson = stableJson(values[key]);
        if (editorJson !== this._baseline[key]) {
          const previous = this._stored[key];
          const next = this._encode(field, values[key], previous);
          if (stableJson(next) !== stableJson(previous)) {
            this._storage.set(key, next);
            this._stored[key] = next;
          }
        }
        this._baseline[key] = editorJson;
        this._baselineValues[key] = cloneValue(values[key]);
      }
    }

    async _runAction (action, failureMessage) {
      try {
        return await action();
      } catch (error) {
        console.error(error);
        const detail = error instanceof Error && error.message ? ` ${error.message}` : '';
        try {
          await showAlert({
            title: this._text(this._labels.error),
            message: `${this._text(failureMessage)}${detail}`,
            okLabel: this._text(this._labels.ok)
          }, this);
        } catch (alertError) {
          console.error(alertError);
        }
        return false;
      }
    }

    async _save ({ notify = true } = {}) {
      if (!this.isOpen || this._saving) return false;
      this._saving = true;
      try {
        if (this._options.onBeforeSave &&
          await this._options.onBeforeSave(this._values(), this) === false) return false;
        if (!this.isOpen) return false;
        if (!await this._validate()) return false;
        if (!this.isOpen) return false;
        const values = this._values();
        this._persist(values);
        this._pending = null;
        if (notify) await this._options.onSave?.(values, this);
        return true;
      } finally {
        this._saving = false;
      }
    }

    async save () {
      const saveButton = this._saveButton;
      if (saveButton) saveButton.disabled = true;
      try {
        const saved = await this._save();
        if (!saved) return false;
        const notice = this._saveNotice ?? (this._reloadOnSave ? this._labels.saveNotice : null);
        if (this._options.closeOnSave !== false) this.close(true);
        if (notice != null && notice !== '') {
          await showAlert({
            title: this._labels.saved,
            message: notice,
            okLabel: this._labels.ok
          }, this);
        }
        return true;
      } finally {
        if (saveButton?.isConnected) saveButton.disabled = false;
      }
    }

    async open (tab) {
      if (this._destroyed) throw new Error('SettingsPanel has been destroyed.');
      if (this.isOpen) return false;
      if (this._dialog && !this._dialog.open) {
        this._dialog.remove();
        this._dialog = null;
        this._form = null;
        this._body = null;
        this._tabs = [];
        this._states.clear();
        this._pending = null;
      }
      this._returnFocus = document.activeElement;
      let dialog;
      if (this._cachedDialog) {
        dialog = this._cachedDialog;
        this._dialog = dialog;
        this._form = this._cachedForm;
        this._body = this._cachedBody;
        this._cachedDialog = null;
        this._cachedForm = null;
        this._cachedBody = null;
        this._loadCachedValues();
        this._activateTab(this._activeTab);
      } else {
        this._load();
        dialog = this._build();
      }
      document.body.append(dialog);
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      this.refreshText();
      if (tab) {
        const index = this._tabs.findIndex(state => state.name === tab);
        if (index >= 0) this._activateTab(index);
      }
      const firstControl = this._tabs[this._activeTab]?.pane.querySelector('input, select, textarea, button');
      firstControl?.focus?.();
      const promise = new Promise(resolve => {
        this._resolveOpen = resolve;
      });
      this._options.onOpen?.(this);
      return promise;
    }

    async cancel () {
      if (!this.isOpen || this._canceling) return false;
      this._canceling = true;
      try {
        if (this._options.onBeforeCancel &&
          await this._options.onBeforeCancel(this) === false) return false;
        this.close(false, { discard: true });
        return true;
      } finally {
        this._canceling = false;
      }
    }

    close (saved = false, { discard = false } = {}) {
      if (!this._dialog) return;
      let pending = null;
      if (!saved && !discard) {
        const values = this._values();
        pending = this._hasUnsavedChanges() ? values : null;
      }
      if (saved || discard) {
        this._pending = null;
      } else {
        this._pending = this._retainPending ? pending : null;
      }
      const dialog = this._dialog;
      const resolve = this._resolveOpen;
      dialog._usClosing = true;
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
      dialog.remove();
      if (this._cacheBody) {
        this._cachedDialog = dialog;
        this._cachedForm = this._form;
        this._cachedBody = this._body;
      } else {
        this._tabs = [];
        this._states.clear();
      }
      this._dialog = null;
      this._form = null;
      this._body = null;
      if (!this._cacheBody) {
        this._titleElement = null;
        this._closeButton = null;
        this._sectionNodes = [];
        this._saveButton = null;
        this._cancelButton = null;
        this._resetButton = null;
      }
      this._resolveOpen = null;
      this._returnFocus?.focus?.();
      this._returnFocus = null;
      try {
        this._options.onClose?.({
          saved,
          hasPending: Boolean(this._pending),
          discarded: Boolean(discard)
        }, this);
      } finally {
        resolve?.(saved);
      }
    }

    async reset ({ save = true } = {}) {
      if (!this.isOpen) return false;
      if (this._options.onBeforeReset &&
        await this._options.onBeforeReset(this) === false) return false;
      this._clearErrors();
      for (const [key, state] of this._states) {
        const value = this._defaultEditor(this._fields[key]);
        state.value = value;
        writeControl(state, value, this);
      }
      this._refreshDescriptions();
      this._refreshVisibility();
      if (!save) return true;
      const saved = await this._save({ notify: false });
      if (saved) await this._options.onReset?.(this);
      return saved;
    }

    _loadCachedValues () {
      this._baseline = {};
      this._baselineValues = {};
      this._stored = {};
      this._clearErrors();
      for (const state of this._states.values()) {
        const { field, key } = state;
        const stored = field.save === false
          ? undefined
          : this._storage.get(key, field.default);
        const persisted = stored === undefined
          ? this._defaultEditor(field)
          : this._decode(field, stored);
        const value = this._pending && Object.hasOwn(this._pending, key)
          ? this._pending[key]
          : persisted;
        if (stableJson(value) !== stableJson(state.value)) {
          state.value = cloneValue(value);
          if (state.control) writeControl(state, state.value, this);
        } else {
          state.value = cloneValue(value);
        }
        this._stored[key] = stored === undefined ? cloneValue(field.default) : stored;
        this._baseline[key] = stableJson(persisted);
        this._baselineValues[key] = cloneValue(persisted);
      }
      this._rebaseVisibleValues();
      this._refreshDescriptions();
      this._refreshVisibility();
    }

    reload () {
      if (!this.isOpen) return false;
      const active = this._activeTab;
      const scrollTop = this._body?.scrollTop ?? 0;
      this._pending = null;
      this._baseline = {};
      this._baselineValues = {};
      this._stored = {};
      this._clearErrors();
      for (const state of this._states.values()) {
        const { field, key } = state;
        const stored = field.save === false
          ? undefined
          : this._storage.get(key, field.default);
        const value = stored === undefined
          ? this._defaultEditor(field)
          : this._decode(field, stored);
        state.value = cloneValue(value);
        if (state.control) writeControl(state, state.value, this);
        this._stored[key] = stored === undefined ? cloneValue(field.default) : stored;
        this._baseline[key] = stableJson(state.value);
        this._baselineValues[key] = cloneValue(state.value);
      }
      this._rebaseVisibleValues();
      this._refreshDescriptions();
      this._refreshVisibility();
      this._activateTab(active);
      if (this._body) this._body.scrollTop = scrollTop;
      return true;
    }

    reinit (fields = this._fields, title = this._title) {
      this._fields = fields;
      this._title = title;
      if (!this.isOpen) {
        this._cachedDialog?.remove();
        this._cachedDialog = null;
        this._cachedForm = null;
        this._cachedBody = null;
        this._tabs = [];
        this._states.clear();
        return false;
      }
      const values = this._values();
      const activeName = this._tabs[this._activeTab]?.name;
      const scrollTop = this._body?.scrollTop ?? 0;
      const focusedKey = this._dialog?.contains(document.activeElement)
        ? document.activeElement.closest('[data-key]')?.dataset.key
        : null;
      const dialog = this._dialog;
      this._pending = values;
      this._tabs = [];
      this._states.clear();
      this._dialog = null;
      this._form = null;
      this._body = null;
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
      dialog.remove();
      this._load();
      const next = this._build();
      document.body.append(next);
      if (typeof next.showModal === 'function') next.showModal();
      else next.setAttribute('open', '');
      const index = this._tabs.findIndex(tab => tab.name === activeName);
      if (index >= 0) this._activateTab(index);
      if (this._body) this._body.scrollTop = scrollTop;
      const focused = focusedKey ? this._states.get(focusedKey)?.control : null;
      const firstControl = this._tabs[this._activeTab]?.pane.querySelector('input, select, textarea, button');
      (focused || firstControl)?.focus?.();
      this._options.onReinit?.(this);
      return true;
    }

    get (key) {
      return this._values()[key];
    }

    getValues () {
      return this._values();
    }

    getInitialValues () {
      return cloneValue(this._baselineValues);
    }

    getChangedKeys () {
      const values = this._values();
      return Object.entries(this._baseline)
        .filter(([key, baseline]) => this._fields[key]?.save !== false &&
          stableJson(values[key]) !== baseline)
        .map(([key]) => key);
    }

    set (key, value) {
      const state = this._states.get(key);
      if (!state || !this.isOpen) return false;
      state.value = value;
      writeControl(state, value, this);
      this._setFieldError(state, '');
      this._notifyChange(key, value);
      return true;
    }

    destroy () {
      if (this._destroyed) return;
      try {
        this.close(false);
      } finally {
        this._cachedDialog?.remove();
        this._cachedDialog = null;
        this._cachedForm = null;
        this._cachedBody = null;
        this._tabs = [];
        this._states.clear();
        this._destroyed = true;
        window.removeEventListener('beforeunload', this._boundUnload);
      }
    }
  }

  const runMessageDialog = (options = {}, panel = null, withCancel = false) => {
    if (typeof options === 'string') options = { message: options };
    ensureStyles();
    const labels = panel?._labels || defaultLabels;
    const title = resolveText(
      options.title,
      panel
    ) || resolveText(withCancel ? labels.confirm : labels.notice, panel);
    const message = resolveText(options.message, panel);
    const okLabel = resolveText(options.okLabel ?? labels.ok, panel);
    const cancelLabel = resolveText(
      options.cancelLabel ?? labels.cancel,
      panel
    );
    return new Promise(resolve => {
      const titleId = `us-alert-title-${++uid}`;
      const messageId = `us-alert-message-${uid}`;
      const dialog = makeElement('dialog', {
        class: 'us-alert',
        role: 'alertdialog',
        'aria-labelledby': titleId,
        'aria-describedby': messageId
      });
      const form = makeElement('div', { class: 'us-alert-form' });
      form.append(
        makeElement('h2', {
          id: titleId,
          class: 'us-alert-title',
          text: title
        }),
        makeElement('div', {
          id: messageId,
          class: 'us-alert-message',
          text: message
        })
      );
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        if (dialog.open && typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
        dialog.remove();
        resolve(value);
      };
      const actions = makeElement('div', { class: 'us-alert-actions' });
      let cancel = null;
      if (withCancel) {
        cancel = makeElement('button', {
          type: 'button',
          class: 'us-settings-button',
          text: cancelLabel
        });
        cancel.addEventListener('click', () => finish(false));
        actions.append(cancel);
      }
      const ok = makeElement('button', {
        type: 'button',
        class: 'us-settings-button us-settings-button-primary',
        text: okLabel
      });
      ok.addEventListener('click', () => finish(true));
      actions.append(ok);
      form.append(actions);
      dialog.append(form);
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        finish(false);
      });
      dialog.addEventListener('click', event => {
        if (event.target === dialog) finish(false);
      });
      document.body.append(dialog);
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      (cancel || ok).focus();
    });
  };

  const showAlert = (options, panel) => runMessageDialog(options, panel, false);
  const showConfirm = (options, panel) => runMessageDialog(options, panel, true);

  const api = {
    VERSION,
    css,
    ensureStyles,
    alert: showAlert,
    confirm: showConfirm,
    createSettingsPanel: options => new SettingsPanel(options)
  };
  Object.defineProperty(root, 'UserscriptSettings', {
    configurable: true,
    enumerable: false,
    value: api
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

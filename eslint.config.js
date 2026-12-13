import neostandard from 'neostandard'
import userscripts from 'eslint-plugin-userscripts'
import globals from 'globals'

const overrides = {}

const userscriptOverrides = {
  '@stylistic/semi': ['error', 'always'],
  '@stylistic/spaced-comment': 'off'
}

export default [
  {
    ignores: [
      '.kilo/**',
      'temp/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**'
    ]
  },
  ...neostandard({
    env: [
      'browser'
    ]
  }),
  {
    rules: {
      ...overrides
    }
  },
  {
    files: [
      '*.config.js'
    ],
    languageOptions: {
      globals: {
        ...globals.node
      }
    }
  },
  {
    files: [
      '**/*.user.js'
    ],
    languageOptions: {
      globals: {
        GM_addStyle: 'readonly',
        GM_cookie: 'readonly',
        GM_getResourceText: 'readonly',
        GM_getValue: 'readonly',
        GM_info: 'readonly',
        GM_listValues: 'readonly',
        GM_registerMenuCommand: 'readonly',
        GM_setValue: 'readonly',
        GM_unregisterMenuCommand: 'readonly',
        GM_xmlhttpRequest: 'readonly'
      }
    },
    plugins: {
      userscripts: {
        rules: userscripts.rules
      }
    },
    rules: {
      ...userscripts.configs.recommended.rules,
      ...userscriptOverrides
    },
    settings: {
      userscriptVersions: {
        tampermonkey: '*',
        violentmonkey: '*'
      }
    }
  },
  {
    files: [
      'src/lib/**/*.js',
      'tests/**/*.js'
    ],
    rules: {
      ...userscriptOverrides
    }
  },
  {
    // Manager APIs (GM_cookie.list and friends) use payload-first callbacks;
    // the Node error-first convention this rule enforces does not apply.
    files: [
      'tests/**/*.js'
    ],
    rules: {
      'n/no-callback-literal': 'off'
    }
  }
]

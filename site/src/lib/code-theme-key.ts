/* The one name for the code box's light or dark choice in localStorage on
   this demo site. Base.astro passes it to Shell's first-paint stamp via
   the codeThemeStorageKey prop, and to the code islands via their
   codeTheme.storageKey mount option, the same split as theme-key.ts. */
export const CODE_THEME_STORAGE_KEY = "hbui-demo-code-theme";

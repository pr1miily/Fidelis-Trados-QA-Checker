/** Product name and tagline, used by the window title, sidebar, splash, About and reports. */
export const APP_NAME = 'Fidelis';
export const APP_TAGLINE = 'for Trados Studio';

declare const __MARTELL_VERSION__: string | undefined;
declare const __MARTELL_BUILT_AT__: string | undefined;

/** Version of the Fidelis UI build (package.json) and when it was built; "dev" outside a Vite build (tests). */
export const APP_VERSION = typeof __MARTELL_VERSION__ === 'string' ? __MARTELL_VERSION__ : 'dev';
export const APP_BUILT_AT = typeof __MARTELL_BUILT_AT__ === 'string' ? __MARTELL_BUILT_AT__ : null;

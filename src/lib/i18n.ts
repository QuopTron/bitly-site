import { createContext, useContext } from "react";
import { DICT_ES } from "./translations.es";

type Lang = "es" | "en";
export const LanguageContext = createContext<Lang>("es");
let currentLang: Lang = "es";
let dictEn: Record<string, string> | null = null;
let cargandoEn: Promise<Record<string, string>> | null = null;
let actualizarRaiz: ((lang: Lang) => void) | null = null;

function textoDe(clave: string, lang: Lang): string {
  const dicc = lang === "en" ? dictEn : DICT_ES;
  return dicc?.[clave] ?? DICT_ES[clave] ?? clave;
}

/** El shell registra aquí su setState: el idioma se propaga por contexto. */
export function registrarIdiomaRaiz(fn: ((lang: Lang) => void) | null): void {
  actualizarRaiz = fn;
  fn?.(currentLang);
}

function cargarIngles(): Promise<Record<string, string>> {
  if (dictEn) return Promise.resolve(dictEn);
  cargandoEn ??= import("./translations.en")
    .then((m) => (dictEn = m.DICT_EN))
    .catch((e) => {
      // Un fallo de red no puede dejar el idioma bloqueado para siempre.
      cargandoEn = null;
      throw e;
    });
  return cargandoEn;
}

function getInitialLang(): Lang {
  if (typeof window === "undefined") return "es";
  const stored = localStorage.getItem("bitly_lang") as Lang | null;
  return stored === "es" || stored === "en" ? stored : "es";
}

/**
 * Aplica el idioma guardado DESPUÉS de hidratar.
 *
 * El módulo arranca en "es" a propósito: el servidor siempre pinta en español
 * y el primer render del cliente tiene que ser idéntico a ese HTML. Leer el
 * localStorage al cargar el módulo hacía que un visitante con "en" guardado
 * hidrataría inglés contra español y React regeneraría el árbol (#418).
 * Se llama desde `usePreferenciasGuardadas`, en el efecto del contenido de la
 * ruta (índice, 404, error), que corre recién cuando eso hidrató.
 */
function aplicarIdioma(lang: Lang): void {
  currentLang = lang;
  actualizarRaiz?.(lang);
  if (lang === "en" && !dictEn) {
    void cargarIngles().then(() => {
      if (currentLang === "en") actualizarRaiz?.("en");
    }).catch(() => {});
  }
}

export function aplicarIdiomaGuardado(): void {
  const guardado = getInitialLang();
  if (guardado !== currentLang) aplicarIdioma(guardado);
}

/**
 * Cambio de idioma iniciado por el visitante.
 *
 * Se guarda y se recarga: los textos viven por todo el arbol y una recarga
 * garantiza que cabecera, hero y modales pinten el idioma nuevo sin quedar
 * con estados viejos. En el arranque, aplicarIdiomaGuardado aplica el idioma
 * sin recargar (si no, seria un bucle).
 */
export function setLanguage(lang: Lang) {
  if (typeof window === "undefined") {
    aplicarIdioma(lang);
    return;
  }
  localStorage.setItem("bitly_lang", lang);
  if (lang === currentLang) {
    aplicarIdioma(lang);
    return;
  }
  window.location.reload();
}

export function getLanguage(): Lang {
  return currentLang;
}

export function useLanguage(): [Lang, (lang: Lang) => void] {
  return [useContext(LanguageContext), setLanguage];
}

export function useI18n(): (key: string) => string {
  const [lang] = useLanguage();
  return (key: string) => textoDe(key, lang);
}

export function i18n(key: string): string {
  return textoDe(key, currentLang);
}

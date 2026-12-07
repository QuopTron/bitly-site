import { useState, useEffect } from "react";
import { DICT_ES } from "./translations.es";

type Lang = "es" | "en";
let currentLang: Lang = "es";
let dictEn: Record<string, string> | null = null;
let cargandoEn: Promise<Record<string, string>> | null = null;
const listeners: Array<(lang: Lang) => void> = [];

function textoDe(clave: string, lang: Lang): string {
  const dicc = lang === "en" ? dictEn : DICT_ES;
  return dicc?.[clave] ?? DICT_ES[clave] ?? clave;
}

function avisar(lang: Lang): void {
  listeners.forEach((fn) => fn(lang));
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("langchange"));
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
export function aplicarIdiomaGuardado(): void {
  const guardado = getInitialLang();
  if (guardado !== currentLang) setLanguage(guardado);
}

export function setLanguage(lang: Lang) {
  currentLang = lang;
  if (typeof window !== "undefined") localStorage.setItem("bitly_lang", lang);
  avisar(lang);
  if (lang === "en" && !dictEn) {
    void cargarIngles().then(() => {
      if (currentLang === "en") avisar("en");
    }).catch(() => {});
  }
}

export function getLanguage(): Lang {
  return currentLang;
}

export function useLanguage(): [Lang, (lang: Lang) => void] {
  const [lang, setLang] = useState(currentLang);
  useEffect(() => {
    listeners.push(setLang);
    return () => {
      const idx = listeners.indexOf(setLang);
      if (idx >= 0) listeners.splice(idx, 1);
    };
  }, []);
  return [lang, setLanguage];
}

export function useI18n(): (key: string) => string {
  const [lang] = useLanguage();
  return (key: string) => textoDe(key, lang);
}

export function i18n(key: string): string {
  return textoDe(key, currentLang);
}

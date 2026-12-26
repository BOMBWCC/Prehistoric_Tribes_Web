import type { LegacyRuntimeState } from "./core/LegacyRuntimeState";
import { languageFolder } from "./story/StoryData";
import { overheadArt, overheadIcons } from "./Settings";
import { ui } from "./text/UiText";

type HelpPage = { id?: string; icon: string; title: string; text: string };
type Help = { sections: { title: string; pages: HelpPage[] }[] };

export async function loadHelp(language: number): Promise<Help> {
  const response = await fetch(`i18n/${languageFolder(language)}/help.json`);
  if (!response.ok) throw new Error("Help unavailable");
  return response.json();
}

/** Adds the card; returns the function that opens it. */
export function attachHelp(app: HTMLElement, runtime: LegacyRuntimeState): () => void {
  const art = (path: string, cls = "") => `<img${cls ? ` class="${cls}"` : ""} src="hd/${path}.webp" alt="">`;
  const dialog = document.createElement("dialog");
  dialog.className = "card help";
  dialog.dataset.uiLabel = "menu.help";
  dialog.innerHTML = `
    <form method="dialog">
      ${art("ui/deco-vine", "deco top")}${art("ui/deco-grass", "deco bottom")}
      <label class="help-index">
        <span class="help-title"></span>
        <select data-ui-label="a11y.helpTopic"></select>
      </label>
      <div class="help-content" aria-live="polite" aria-atomic="true">
        ${art("ui/glyph-help", "help-icon")}
        <div class="help-symbols" data-topic="glyph-settings" hidden>
          ${art("menu/sound-on")}${art("ui/glyph-help")}${art("ui/cmd-map")}
        </div>
        <div class="help-symbols" data-topic="heart" hidden>
          ${overheadIcons.map(group => `<span>${overheadArt(group)}</span>`).join("")}
        </div>
        <h2></h2>
        <p class="help-page"></p>
      </div>
      <div class="help-nav">
        <button type="button" class="help-prev" data-ui-label="a11y.previous">${art("ui/btn-next")}</button>
        <span class="help-count"></span>
        <button type="button" class="help-next" data-ui-label="a11y.next">${art("ui/btn-next")}</button>
      </div>
      <button class="corner no" value="close" data-ui-label="a11y.close">${art("ui/btn-x")}</button>
    </form>`;
  const section = dialog.querySelector<HTMLElement>(".help-title")!;
  const index = dialog.querySelector("select")!;
  const content = dialog.querySelector<HTMLElement>(".help-content")!;
  const title = dialog.querySelector("h2")!;
  const page = dialog.querySelector<HTMLElement>(".help-page")!;
  const icon = dialog.querySelector<HTMLImageElement>(".help-icon")!;
  const diagrams = Array.from(dialog.querySelectorAll<HTMLElement>(".help-symbols"));
  const count = dialog.querySelector<HTMLElement>(".help-count")!;
  const nav = dialog.querySelector<HTMLElement>(".help-nav")!;

  // The native picker groups topics by section. Arrows loop through the whole guide.
  let pages: (HelpPage & { section: string })[] = [];
  const draw = (position: number) => {
    const at = (position + pages.length) % pages.length;
    const shown = pages[at]!;
    index.selectedIndex = at;
    section.textContent = shown.section;
    content.scrollTop = 0;
    title.textContent = shown.title;
    page.textContent = shown.text;
    icon.src = `hd/ui/${shown.icon}.webp`;
    diagrams.forEach(strip => { strip.hidden = strip.dataset.topic !== shown.icon; });
    icon.hidden = diagrams.some(strip => !strip.hidden);
    count.textContent = `${at + 1} / ${pages.length}`;
  };
  index.addEventListener("change", () => draw(index.selectedIndex));
  dialog.querySelector(".help-prev")!.addEventListener("click", () => draw(index.selectedIndex - 1));
  dialog.querySelector(".help-next")!.addEventListener("click", () => draw(index.selectedIndex + 1));

  // A late response from a previous opening must not reset the new page or language.
  let request = 0;
  const load = async (id: number) => {
    try {
      const help = await loadHelp(runtime.language);
      if (id !== request || !dialog.open) return;
      pages = help.sections.flatMap((group) => group.pages.map((entry) => ({ ...entry, section: group.title })));
      if (!pages.length) throw new Error("Empty help");
      index.replaceChildren(...help.sections.map(({ title, pages }) => {
        const group = document.createElement("optgroup");
        group.label = title;
        group.append(...pages.map((entry) => new Option(entry.title)));
        return group;
      }));
      index.disabled = false;
      nav.hidden = false;
      draw(0);
    } catch {
      if (id === request && dialog.open) page.textContent = ui("a11y.helpUnavailable");
    }
  };

  // Keys pressed in the card must not reach the game (Esc closes the dialog itself).
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.addEventListener("keyup", (event) => event.stopPropagation());
  // The back gesture: the card puts an entry in the history (only if the current one is not already
  // the help's) and closes when going back leaves it. Closed another way (✕, Esc), the entry stays
  // and the next opening uses it again -- no history.back() of its own: that went back only a moment
  // later and closed a card opened in between (BUG-036). One back press after ✕ then does nothing.
  window.addEventListener("popstate", () => {
    if (dialog.open && !(history.state as { help?: boolean } | null)?.help) dialog.close();
  });

  app.append(dialog);
  return () => {
    index.disabled = true;
    nav.hidden = true;
    section.textContent = ui("menu.help");
    title.textContent = page.textContent = "";
    icon.hidden = false;
    diagrams.forEach(strip => { strip.hidden = true; });
    icon.src = "hd/ui/glyph-help.webp";
    dialog.lang = languageFolder(runtime.language);
    dialog.showModal();
    if (!(history.state as { help?: boolean } | null)?.help) history.pushState({ help: true }, "");
    void load(++request);
  };
}

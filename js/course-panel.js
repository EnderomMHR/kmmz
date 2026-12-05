/* KMMZ: reusable drawer for scheduled course details, on both types of stop pages.
   Shares the tested course matching helpers with the map; no route is invented. */
(function (root) {
  "use strict";

  const DAYS = Object.freeze({
    workday: "Dni robocze", saturday: "Soboty",
    sunday: "Niedziele", holiday: "Święta"
  });

  function clockMinutes(time) {
    if (!/^\d{2}:\d{2}$/.test(String(time))) return NaN;
    const [h, m] = String(time).split(":").map(Number);
    return h < 24 && m < 60 ? h * 60 + m : NaN;
  }

  /* Only future stops have a time-to-reach. Previous stops remain blank.
     Account for a scheduled trip continuing after midnight. */
  function createJourneyRows(rows, boardingIndex) {
    if (!Array.isArray(rows) || boardingIndex < 0 ||
        boardingIndex >= rows.length - 1) return [];
    let last = -1;
    let day = 0;
    const absolute = rows.map(row => {
      const current = clockMinutes(row.time);
      if (!Number.isFinite(current)) return NaN;
      if (last >= 0 && current < last) day += 1440;
      last = current;
      return current + day;
    });
    const origin = absolute[boardingIndex];
    if (!Number.isFinite(origin)) return [];
    return rows.map((row, i) => ({
      number: i + 1,
      time: row.time,
      name: row.stop_name || String(row.stop_id || ""),
      past: i < boardingIndex,
      selected: i === boardingIndex,
      duration: i < boardingIndex ? "" :
        (Number.isFinite(absolute[i]) ? String(absolute[i] - origin) + " min" : "")
    }));
  }

  const api = { clockMinutes, createJourneyRows, DAYS };
  root.KMMZCoursePanel = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  const cache = new Map();
  let dialog = null;
  let activeRequest = 0;
  let hideTimer = null;
  let previousFocus = null;

  function createDrawer() {
    if (dialog) return dialog;
    const holder = document.createElement("div");
    holder.className = "kmmz-cp-layer";
    holder.hidden = true;
    holder.innerHTML = `
      <button class="kmmz-cp-backdrop" type="button" aria-label="Zamknij szczegóły kursu"></button>
      <aside class="kmmz-cp-sheet" role="dialog" aria-modal="true"
          aria-labelledby="kmmz-cp-title" tabindex="-1">
        <svg class="kmmz-cp-art" viewBox="0 0 600 1000" preserveAspectRatio="none" aria-hidden="true">
          <path d="M -100 170 C 90 8, 226 277, 470 110 S 760 145, 545 385 S 310 565, 690 795"
            stroke="#005bbb" stroke-width="19" fill="none" opacity=".27"/>
          <path d="M -120 360 C 170 150, 195 455, 590 245 S 270 650, 645 980"
            stroke="#ffc400" stroke-width="17" fill="none" opacity=".30"/>
          <path d="M -90 630 C 210 430, 410 760, 585 515 S 120 815, 670 1110"
            stroke="#009966" stroke-width="18" fill="none" opacity=".27"/>
        </svg>
        <div class="kmmz-cp-header">
          <div class="kmmz-cp-header-top">
            <div>
              <span class="kmmz-cp-eyebrow">KMMZ · Szczegóły kursu</span>
              <h2 class="kmmz-cp-title" id="kmmz-cp-title">Szczegóły kursu</h2>
            </div>
            <button type="button" class="kmmz-cp-close" aria-label="Zamknij panel">×</button>
          </div>
          <div class="kmmz-cp-meta">
            <span class="kmmz-cp-day"></span>
            <span class="kmmz-cp-departure"></span>
          </div>
        </div>
        <div class="kmmz-cp-content">
          <div class="kmmz-cp-status" role="status" aria-live="polite">Wczytywanie kursu…</div>
          <div class="kmmz-cp-list" hidden aria-label="Przystanki wybranego kursu"></div>
        </div>
      </aside>`;
    document.body.appendChild(holder);
    holder.querySelector(".kmmz-cp-backdrop").addEventListener("click", closeDrawer);
    holder.querySelector(".kmmz-cp-close").addEventListener("click", closeDrawer);
    dialog = holder;
    return dialog;
  }

  function openDrawer(button) {
    const layer = createDrawer();
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    const currentFocus = document.activeElement;
    if (currentFocus && !layer.contains(currentFocus)) previousFocus = currentFocus;
    layer.hidden = false;
    document.body.classList.add("kmmz-cp-body-open");
    // Run after the first frame so the sheet visibly slides from the left.
    requestAnimationFrame(() => { if (!layer.hidden) layer.classList.add("is-open"); });
    layer.querySelector(".kmmz-cp-close").focus({ preventScroll: true });
    layer.querySelector(".kmmz-cp-title").textContent =
      "Linia " + (button.dataset.kmmzLine || "") + " → " +
      (button.dataset.kmmzDestination || "kierunek kursu");
    layer.querySelector(".kmmz-cp-day").textContent =
      DAYS[button.dataset.kmmzDay] || button.dataset.kmmzDay || "";
    layer.querySelector(".kmmz-cp-departure").textContent =
      "Odjazd " + (button.dataset.kmmzTime || "");
    layer.querySelector(".kmmz-cp-content").scrollTop = 0;
    layer.querySelector(".kmmz-cp-list").hidden = true;
    const status = layer.querySelector(".kmmz-cp-status");
    status.hidden = false;
    status.textContent = "Wczytywanie przebiegu kursu…";
  }

  function closeDrawer() {
    activeRequest++;
    if (!dialog || dialog.hidden) return;
    dialog.classList.remove("is-open");
    document.body.classList.remove("kmmz-cp-body-open");
    hideTimer = setTimeout(() => {
      if (dialog && !dialog.classList.contains("is-open")) dialog.hidden = true;
      hideTimer = null;
    }, 370);
    if (previousFocus && previousFocus.isConnected &&
        typeof previousFocus.focus === "function") {
      previousFocus.focus({ preventScroll: true });
    }
  }

  function showMessage(message) {
    if (!dialog || dialog.hidden) return;
    const status = dialog.querySelector(".kmmz-cp-status");
    status.hidden = false;
    status.textContent = message;
    dialog.querySelector(".kmmz-cp-list").hidden = true;
  }

  function loadJson(rootUrl, relative) {
    const url = new URL(relative, rootUrl).href;
    if (!cache.has(url)) {
      const promise = fetch(url, { cache: "no-store" }).then(response => {
        if (!response.ok) throw new Error("Nie udało się pobrać danych.");
        return response.json();
      }).catch(error => {
        cache.delete(url);
        throw error;
      });
      cache.set(url, promise);
    }
    return cache.get(url);
  }

  function renderRows(rows, selected) {
    const layer = dialog;
    const list = layer.querySelector(".kmmz-cp-list");
    const content = layer.querySelector(".kmmz-cp-content");
    const display = createJourneyRows(rows, selected);
    if (!display.length) {
      showMessage("Nie udało się wyświetlić przystanków tego kursu.");
      return;
    }
    list.replaceChildren();
    for (const stop of display) {
      const row = document.createElement("div");
      row.className = "kmmz-cp-row" +
        (stop.past ? " is-past" : "") +
        (stop.selected ? " is-selected" : "");
      if (stop.selected) row.setAttribute("aria-current", "step");

      const number = document.createElement("span");
      number.className = "kmmz-cp-number";
      number.textContent = stop.number + ".";

      const time = document.createElement("span");
      time.className = "kmmz-cp-clock";
      time.textContent = stop.time;

      const duration = document.createElement("span");
      duration.className = "kmmz-cp-duration";
      duration.textContent = stop.duration;

      const spacer = document.createElement("span");
      spacer.className = "kmmz-cp-arrow-spacer";
      spacer.setAttribute("aria-hidden", "true");

      const name = document.createElement("span");
      name.className = "kmmz-cp-name";
      name.textContent = stop.name;

      row.append(number, time, duration, spacer, name);
      list.appendChild(row);
    }
    layer.querySelector(".kmmz-cp-status").hidden = true;
    list.hidden = false;
    const selectedRow = list.children[selected];
    if (selectedRow && selected > 6) {
      // Scroll only within the sheet, not the underlying timetable page.
      content.scrollTop = Math.max(0, list.offsetTop + selectedRow.offsetTop - 140);
    }
  }

  async function showCourse(button) {
    const line = String(button.dataset.kmmzLine || "");
    const day = button.dataset.kmmzDay || "";
    const stopId = String(button.dataset.kmmzStopId || "");
    const time = button.dataset.kmmzTime || "";
    const slug = button.dataset.kmmzSlug || "";
    const file = button.dataset.kmmzFile || "";
    const symbols = Array.from(button.dataset.kmmzSymbols || "");
    if (!/^\d{1,3}$/.test(line) || !/^\d{4}$/.test(stopId) ||
        !DAYS[day] || !Number.isFinite(clockMinutes(time))) return;

    const requestId = ++activeRequest;
    openDrawer(button);
    const rootUrl = new URL(document.body.dataset.courseRoot || "../", document.baseURI);
    try {
      const [lineData, tripsData] = await Promise.all([
        loadJson(rootUrl, "data/rozklady/linie/" + Number(line) + ".json"),
        loadJson(rootUrl, "data/trips/" + line.padStart(3, "0") + ".json")
      ]);
      if (requestId !== activeRequest) return;
      const matching = root.KMMZTripRoute;
      if (!matching) {
        showMessage("Nie można wczytać modułu kursów. Odśwież stronę.");
        return;
      }
      const directions = Array.isArray(lineData.directions) ? lineData.directions : [];
      // Route filename identifies the *specific occurrence* of a stop, which
      // matters for circular lines and repeated visits to one physical stop.
      const direction = directions.find(d =>
        d.slug === slug && (d.timetables || []).some(t =>
          t.file === file && String(t.stop_id) === stopId
        )
      ) || directions.find(d =>
        (d.timetables || []).some(t => t.file === file && String(t.stop_id) === stopId)
      );
      if (!direction) {
        showMessage("Nie udało się rozpoznać kierunku wybranego odjazdu.");
        return;
      }
      let displayDirection = button.dataset.kmmzDestination || direction.name;
      if (button.dataset.kmmzSource !== "stop") {
        const segmentGate = direction.variant_destination_from_segment;
        if (!segmentGate || segmentGate === displayDirection) {
          for (const symbol of symbols) {
            if (direction.variant_destinations?.[symbol]) {
              displayDirection = direction.variant_destinations[symbol];
              break;
            }
          }
        }
      }
      dialog.querySelector(".kmmz-cp-title").textContent =
        "Linia " + line + " → " + displayDirection;
      const departure = {
        line, direction_slug: direction.slug,
        direction_index: directions.indexOf(direction),
        day_type: day, time, symbols, display_direction: displayDirection
      };
      const found = matching.findTripForDeparture(departure, stopId, lineData, tripsData);
      if (!found.trip) {
        showMessage(found.error || "Nie udało się jednoznacznie znaleźć kursu.");
        return;
      }
      const boardingIndex = matching.findBoardingIndex(found.trip, stopId, time);
      if (boardingIndex < 0) {
        showMessage("Nie można jednoznacznie ustalić wybranego odjazdu na tej trasie.");
        return;
      }
      const rows = matching.getTripStopRows(found.trip, lineData, new Map());
      if (!rows.length) {
        showMessage("Brak listy przystanków dla tego kursu.");
        return;
      }
      renderRows(rows, boardingIndex);
    } catch (error) {
      if (requestId !== activeRequest) return;
      console.warn("KMMZ: błąd szczegółów kursu", error);
      showMessage("Nie udało się wczytać szczegółów kursu. Spróbuj ponownie.");
    }
  }


  function replaceTimeWithButton(element, data) {
    if (!element || !element.parentNode) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = element.className + " kmmz-course-trigger";
    // Original contents (time and optional superscript) are generated by KMMZ.
    button.innerHTML = element.innerHTML;
    button.title = "Pokaż pełny przebieg kursu";
    button.setAttribute("aria-label", "Pokaż przebieg kursu linii " +
      data.kmmzLine + " o " + data.kmmzTime);
    for (const [key, value] of Object.entries(data)) button.dataset[key] = value;
    element.replaceWith(button);
  }

  function enhanceTimetablePages() {
    const body = document.body;
    if (body.dataset.courseLine) {
      // Preserve source HTML time elements and their legacy styling; enhance
      // them as native buttons only when this line has actual course data.
      if (body.dataset.courseAvailable !== "true") return;
      for (const section of document.querySelectorAll(".timetable .section-title")) {
        const day = Object.keys(DAYS).find(key => section.classList.contains(key));
        const grid = section.nextElementSibling;
        if (!day || !grid?.classList.contains("times")) continue;
        for (const element of grid.querySelectorAll("div.time")) {
          const time = element.firstChild?.textContent?.trim() || "";
          if (!Number.isFinite(clockMinutes(time))) continue;
          replaceTimeWithButton(element, {
            kmmzLine: body.dataset.courseLine,
            kmmzSlug: body.dataset.courseSlug,
            kmmzStopId: body.dataset.courseStopId,
            kmmzFile: body.dataset.courseFile,
            kmmzDay: day,
            kmmzTime: time,
            kmmzSymbols: element.querySelector("sup")?.textContent?.trim() || "",
            kmmzDestination: body.dataset.courseDirection || ""
          });
        }
      }
      return;
    }

    // Chronological stop board: each card carries its line link, visible
    // direction, and sits inside a specific service-day tab.
    const available = new Set((body.dataset.courseAvailableLines || "").split(","));
    const stopId = body.dataset.courseStopId || "";
    for (const card of document.querySelectorAll(".departures-section .departure-card")) {
      const element = card.querySelector("div.dep-time");
      const link = card.querySelector("a.dep-line");
      const line = link?.textContent?.trim() || "";
      const day = card.closest(".departures-section")?.id || "";
      if (!element || !link || !available.has(line) || !DAYS[day]) continue;
      const time = element.textContent.trim();
      if (!Number.isFinite(clockMinutes(time))) continue;
      const href = link.getAttribute("href") || "";
      const parts = new URL(href, document.baseURI).pathname.split("/");
      if (parts[parts.length - 3] !== "rozklady") continue;
      const file = decodeURIComponent(parts[parts.length - 1]);
      replaceTimeWithButton(element, {
        kmmzLine: line,
        kmmzStopId: stopId,
        kmmzFile: file,
        kmmzDay: day,
        kmmzTime: time,
        kmmzSymbols: "",
        kmmzDestination: card.querySelector(".dep-direction")?.textContent?.trim() || "",
        kmmzSource: "stop"
      });
    }
  }

  function handleDocumentClick(event) {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest(".kmmz-course-trigger");
    if (!button) return;
    event.preventDefault();
    showCourse(button);
  }

  function handleKeyDown(event) {
    if (!dialog || dialog.hidden || !dialog.classList.contains("is-open")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeDrawer();
    } else if (event.key === "Tab") {
      // The dismiss button is the only control inside the panel.
      event.preventDefault();
      dialog.querySelector(".kmmz-cp-close").focus({ preventScroll: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", enhanceTimetablePages, { once: true });
  } else {
    enhanceTimetablePages();
  }
  document.addEventListener("click", handleDocumentClick);
  document.addEventListener("keydown", handleKeyDown);
})(typeof window !== "undefined" ? window : globalThis);

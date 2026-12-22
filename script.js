/* ==========================================================================
   MCL PARK & GREEN BELT ADOPTION PORTAL — APPLICATION ENGINE
   Municipal Corporation Ludhiana

   CONTRACTS THAT MUST NOT CHANGE
   ------------------------------
   1. parks_data.json schema. Fields consumed here, unchanged:
        id, name, category, zone, ward, area_sqm, lat, lng,
        authority, status, footfall, contract_end
   2. Form CSR-1 payload. Field names, option values, the Netlify
      `form-name`, the POST to "/" and the mailto fallback are all
      byte-for-byte as they were. Downstream systems (Netlify Forms
      dashboard, Horticulture Cell mailbox) depend on them.
   3. CSV export. Same column order, same header spellings, same
      filename pattern.

   Section map:
     01 State                     07 CSV export
     02 Element cache             08 Google Maps / GIS
     03 Boot                      09 Dossier modal (+ focus trap)
     04 Filtering & sorting       10 Form CSR-1 submission
     05 Rendering (cards/table)   11 Derived panels (impact, stewardship)
     06 Filter UI plumbing        12 Toast
   ========================================================================== */

(function () {
  "use strict";

  /* ======================================================================
     01 · STATE
     ====================================================================== */

  let ALL_SITES = [];
  let FILTERED_SITES = [];

  // Focal Point Industrial Belt ward mapping
  const FOCAL_POINT_PHASES = {
    ALL_FP: {
      label: "All Focal Point (W. 21, 25–28)",
      shortLabel: "All Focal Point",
      wards: [21, 25, 26, 27, 28],
    },
    P123: {
      label: "Phase 1, 2 & 3 (Ward 26)",
      shortLabel: "Focal Point Ph. 1, 2 & 3",
      wards: [26],
    },
    P4: {
      label: "Phase 4 & 4A (Wards 27, 28)",
      shortLabel: "Focal Point Ph. 4 & 4A",
      wards: [27, 28],
    },
    P58: {
      label: "Phase 5, 8 & 8 Residential (Ward 21)",
      shortLabel: "Focal Point Ph. 5, 8 & 8 Res.",
      wards: [21],
    },
    P67: {
      label: "Phase 6 & 7 (Ward 25)",
      shortLabel: "Focal Point Ph. 6 & 7",
      wards: [25],
    },
  };

  // Filter state
  let selectedStatus = "ALL";       // ALL | Available | PMC Managed | Adopted
  let selectedFocalPoint = "ALL";   // ALL | ALL_FP | P123 | P4 | P58 | P67
  let selectedZone = "ALL";         // ALL | A | B | C | D
  let selectedConstituency = "ALL"; // ALL | constituency name
  let selectedWard = "ALL";         // ALL | <ward number as string>
  let selectedCondition = "ALL";    // ALL | Good | Better | Average | Bad | Not Recorded
  let currentView = "cards";        // cards | split | map | table
  let selectedId = null;

  // Map-specific layer & color mode
  let selectedMapLayer = "ALL";     // ALL | MCL | PMC | Unattended | FOC | Under Construction
  let mapColorMode = "maintained";  // zone | maintained | condition

  /* Progressive rendering. Filtering, sorting and CSV export always run
     over the complete result set; only the number of DOM nodes is capped.
     Rendering all 918 records on every keystroke pushed the document past
     7,000 nodes and made re-filtering visibly janky. */
  const RENDER_CHUNK = 48;
  let renderLimit = RENDER_CHUNK;

  // GIS
  let map = null;
  let markerCluster = null;
  const markersById = Object.create(null);
  let mapsAvailable = false;      // true only once the Maps SDK really works

  const SQM_PER_ACRE = 4046.86;

  const byId = (id) => document.getElementById(id);
  let pendingTheme = null;

  const els = {};

  /* ======================================================================
     02 · ELEMENT CACHE
     ====================================================================== */

  function cacheEls() {


    // Registry views
    els.resultsCardsPane = byId("resultsCardsPane");
    els.siteList = byId("siteList");
    els.tableContainer = byId("tableContainer");
    els.tableBody = byId("tableBody");
    els.govTable = byId("govTable");
    els.viewCardsBtn = byId("viewCardsBtn");
    els.viewSplitBtn = byId("viewSplitBtn");
    els.viewMapBtn = byId("viewMapBtn");
    els.viewTableBtn = byId("viewTableBtn");
    els.gisArea = byId("gisArea");
    els.gisSplitLayout = byId("gisSplitLayout");
    els.gisSplitListPane = byId("gisSplitListPane");
    els.gisSplitList = byId("gisSplitList");
    els.gisSplitCount = byId("gisSplitCount");
    els.gisPanel = byId("gisPanel");
    els.loadMoreWrap = byId("loadMoreWrap");

    // Filters
    els.searchInput = byId("searchInput");
    els.searchClear = byId("searchClear");
    els.statusTabs = byId("statusTabs");
    els.focalPointSelect = byId("focalPointSelect");
    els.focalPointChips = byId("focalPointChips");
    els.zoneSelect = byId("zoneSelect");
    els.constituencySelect = byId("constituencySelect");
    els.wardSelect = byId("wardSelect");
    els.conditionSelect = byId("conditionSelect");
    els.sortSelect = byId("sortSelect");
    els.resultCount = byId("resultCount");
    els.resetFilters = byId("resetFilters");
    els.activeFilters = byId("activeFilters");

    // Mobile filter sheet
    els.filtersPanel = byId("filtersPanel");
    els.filtersOpenBtn = byId("filtersOpenBtn");
    els.filtersCloseBtn = byId("filtersCloseBtn");
    els.filtersScrim = byId("filtersScrim");
    els.filtersApplyBtn = byId("filtersApplyBtn");
    els.filtersApplyCount = byId("filtersApplyCount");
    els.filterCountBadge = byId("filterCountBadge");

    // Statistics
    els.statTotal = byId("statTotal");
    els.statAvailable = byId("statAvailable");
    els.statRwa = byId("statRwa");
    els.statAdopted = byId("statAdopted");
    els.statArea = byId("statArea");

    // Derived panels
    els.meterZones = byId("meterZones");
    els.meterCondition = byId("meterCondition");
    els.meterConstituency = byId("meterConstituency");
    els.figureStack = byId("figureStack");

    // GIS
    els.map = byId("map");
    els.mapLegend = byId("mapLegend");
    els.mapLayerBar = byId("mapLayerBar");
    els.mapColorZoneBtn = byId("mapColorZoneBtn");
    els.mapColorMaintBtn = byId("mapColorMaintBtn");
    els.mapColorCondBtn = byId("mapColorCondBtn");
    els.gisPendingNote = byId("gisPendingNote");
    els.mapPending = byId("mapPending");
    els.mapPendingTitle = byId("mapPendingTitle");
    els.mapPendingBody = byId("mapPendingBody");

    // Modal · dossier
    els.modalOverlay = byId("modalOverlay");
    els.modalContainer = byId("modalContainer");
    els.modalClose = byId("modalClose");
    els.modalSiteBlock = byId("modalSiteBlock");
    els.modalId = byId("modalId");
    els.modalStatusBadge = byId("modalStatusBadge");
    els.modalTitle = byId("modalTitle");
    els.modalConstituency = byId("modalConstituency");
    els.modalZone = byId("modalZone");
    els.modalWard = byId("modalWard");
    els.modalCondition = byId("modalCondition");
    els.modalAddress = byId("modalAddress");
    els.modalArea = byId("modalArea");
    els.modalMaintainedBy = byId("modalMaintainedBy");
    els.modalAgency = byId("modalAgency");
    els.modalCoords = byId("modalCoords");
    els.streetViewFrame = byId("streetViewFrame");
    els.modalMiniMap = byId("modalMiniMap");
    els.tabStreetView = byId("tabStreetView");
    els.tabSatellite = byId("tabSatellite");
    els.modalLocateGis = byId("modalLocateGis");
    els.modalMapsLink = byId("modalMapsLink");
    els.modalStreetViewLink = byId("modalStreetViewLink");

    // Modal · form
    els.interestForm = byId("interestForm");
    els.formHeading = byId("formHeading");
    els.formSubtext = byId("formSubtext");
    els.orgName = byId("orgName");
    els.orgType = byId("orgType");
    els.contactName = byId("contactPerson") || byId("contactName");
    els.contactRole = byId("contactRole");
    els.contactEmail = byId("contactEmail");
    els.contactPhone = byId("contactPhone");
    els.siteOfInterest = byId("siteOfInterest");
    els.themeSelect = byId("themeSelect");
    els.customThemeWrap = byId("customThemeWrap");
    els.customThemeName = byId("customThemeName");
    els.budgetRange = byId("budgetRange");
    els.proposedDuration = byId("proposedDuration");
    els.contactMessage = byId("contactMessage");
    els.submitBtn = byId("submitBtn");
    els.submitBtnLabel = byId("submitBtnLabel");

    // Modal · receipt
    els.modalSuccessCard = byId("modalSuccessCard");
    els.receiptRef = byId("receiptRef");
    els.receiptCopyBtn = byId("receiptCopyBtn");
    els.receiptTimestamp = byId("receiptTimestamp");
    els.receiptSite = byId("receiptSite");
    els.receiptOrg = byId("receiptOrg");
    els.receiptSignatory = byId("receiptSignatory");
    els.receiptContact = byId("receiptContact");
    els.receiptTheme = byId("receiptTheme");
    els.receiptPrintBtn = byId("receiptPrintBtn");
    els.receiptCloseBtn = byId("receiptCloseBtn");

    // Modal · adoption document upload
    els.adoptionDropZone = byId("adoptionDropZone");
    els.adoptionFileInput = byId("adoptionFileInput");
    els.adoptionFilePreview = byId("adoptionFilePreview");
    els.adoptionFileIcon = byId("adoptionFileIcon");
    els.adoptionFileName = byId("adoptionFileName");
    els.adoptionFileSize = byId("adoptionFileSize");
    els.adoptionFileRemoveBtn = byId("adoptionFileRemoveBtn");

    // Entry points & misc
    els.openInterestGlobal = byId("openInterestGlobal");
    els.openInterestFooter = byId("openInterestFooter");
    els.openInterestFooter2 = byId("openInterestFooter2");
    els.toast = byId("toast");
    els.siteYear = byId("siteYear");
  }

  /* ======================================================================
     03 · BOOT
     ====================================================================== */

  async function init() {
    cacheEls();
    bindEvents();

    if (els.siteYear) els.siteYear.textContent = String(new Date().getFullYear());

    try {
      const res = await fetch("parks_data.json");
      if (!res.ok) throw new Error("HTTP " + res.status);
      ALL_SITES = await res.json();
      if (!Array.isArray(ALL_SITES)) throw new Error("Unexpected dataset shape");
    } catch (err) {
      console.error("Could not load parks_data.json", err);
      renderRegistryError();
      return;
    }

    populateConstituencyDropdown();
    populateWardDropdown();
    updateFocalPointCounts();
    updateStatistics();
    updateStatusCounts();
    updateConditionDropdownCounts();
    buildImpactPanels();
    renderMapLegend();
    applyFilters();
    initGis();
  }

  function renderRegistryError() {
    if (!els.siteList) return;
    els.siteList.innerHTML =
      '<div class="empty-state">' +
      "<h3>The municipal register could not be loaded</h3>" +
      "<p>The dataset <code>parks_data.json</code> did not load. Please reload the " +
      "page. If the problem persists, contact the Municipal Corporation on " +
      '<a href="tel:+919086791867">90867-91867</a>.</p>' +
      "</div>";
  }

  /* ======================================================================
     04 · FILTERING & SORTING
     Logic is preserved exactly, including the "ward 12" / "w12" keyword
     shortcut and its short-circuit behaviour.
     ====================================================================== */

  function applyFilters(options) {
    const resetPaging = !options || options.resetPaging !== false;

    const q = els.searchInput.value.trim().toLowerCase();

    // "ward 12", "w12", "Ward12" → match ward 12 directly.
    const wardSearchMatch = q.match(/(?:ward|w)\s*([0-9]{1,2})/);
    const targetWardFromQuery = wardSearchMatch ? parseInt(wardSearchMatch[1], 10) : null;

    FILTERED_SITES = ALL_SITES.filter((s) => {
      if (selectedStatus !== "ALL" && s.status !== selectedStatus) return false;
      if (selectedFocalPoint !== "ALL") {
        const phase = FOCAL_POINT_PHASES[selectedFocalPoint];
        if (phase && !phase.wards.includes(s.ward)) return false;
      }
      if (selectedZone !== "ALL" && s.zone !== selectedZone) return false;
      if (selectedConstituency !== "ALL" && s.constituency !== selectedConstituency) return false;
      if (selectedWard !== "ALL" && String(s.ward) !== String(selectedWard)) return false;
      if (selectedCondition !== "ALL" && s.condition !== selectedCondition) return false;

      if (q) {
        if (targetWardFromQuery && s.ward === targetWardFromQuery) return true;
        const haystack = [
          s.name, s.id, s.address, "zone " + s.zone, s.constituency,
          "ward " + s.ward, s.maintained_by, s.agency, s.status, s.condition
        ].filter(Boolean).join(" ").toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    sortFiltered(els.sortSelect.value);

    const isFiltered =
      q !== "" ||
      selectedStatus !== "ALL" ||
      selectedFocalPoint !== "ALL" ||
      selectedZone !== "ALL" ||
      selectedConstituency !== "ALL" ||
      selectedWard !== "ALL" ||
      selectedCondition !== "ALL";

    els.resetFilters.hidden = !isFiltered;

    if (resetPaging) {
      renderLimit = RENDER_CHUNK;
      if (els.resultsCardsPane) els.resultsCardsPane.scrollTop = 0;
      if (els.tableContainer) els.tableContainer.scrollTop = 0;
      if (els.gisSplitList) els.gisSplitList.scrollTop = 0;
    }

    renderActiveFilters(isFiltered);
    updateFilterCountBadge();
    updateMapLayerCounts();
    renderViews();
    renderMapMarkers();
  }

  function sortFiltered(sort) {
    if (sort === "name") {
      FILTERED_SITES.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    } else if (sort === "area-desc") {
      FILTERED_SITES.sort((a, b) => {
        const av = typeof a.area_sqm === "number" ? a.area_sqm : -1;
        const bv = typeof b.area_sqm === "number" ? b.area_sqm : -1;
        return bv - av;
      });
    } else if (sort === "area-asc") {
      FILTERED_SITES.sort((a, b) => {
        const av = typeof a.area_sqm === "number" ? a.area_sqm : Number.POSITIVE_INFINITY;
        const bv = typeof b.area_sqm === "number" ? b.area_sqm : Number.POSITIVE_INFINITY;
        return av - bv;
      });
    } else if (sort === "ward") {
      FILTERED_SITES.sort(
        (a, b) => (a.ward || 999) - (b.ward || 999) || (a.name || "").localeCompare(b.name || "")
      );
    } else if (sort === "zone") {
      FILTERED_SITES.sort(
        (a, b) => (a.zone || "").localeCompare(b.zone || "") || (a.name || "").localeCompare(b.name || "")
      );
    }
  }

  function resetAllFilters() {
    els.searchInput.value = "";
    els.searchClear.hidden = true;

    selectedStatus = "ALL";
    setStatusChecked("ALL");

    selectedFocalPoint = "ALL";
    syncFocalPointUI();

    selectedZone = "ALL";
    els.zoneSelect.value = "ALL";
    selectedConstituency = "ALL";
    if (els.constituencySelect) els.constituencySelect.value = "ALL";
    selectedWard = "ALL";
    els.wardSelect.value = "ALL";
    selectedCondition = "ALL";
    if (els.conditionSelect) els.conditionSelect.value = "ALL";
    selectedMapLayer = "ALL";
    syncMapLayerChipUI();
    els.sortSelect.value = "name";

    applyFilters();
  }

  /* ======================================================================
     05 · RENDERING
     ====================================================================== */

  function renderViews() {
    const total = ALL_SITES.length;
    const n = FILTERED_SITES.length;

    // Announced politely via role="status" on the container.
    els.resultCount.innerHTML =
      "Showing <strong>" + n.toLocaleString("en-IN") + "</strong> of " +
      total.toLocaleString("en-IN") + " site" + (total === 1 ? "" : "s");

    if (els.filtersApplyCount) els.filtersApplyCount.textContent = n.toLocaleString("en-IN");

    if (currentView === "cards") {
      renderCardList();
    } else if (currentView === "split") {
      renderSplitList();
    } else if (currentView === "table") {
      renderTableList();
    }

    renderLoadMore();
    renderMapMarkers();
  }

  function visibleSlice() {
    return FILTERED_SITES.slice(0, renderLimit);
  }

  function statusTagClass(status) {
    if (status === "Available") return "tag--status-available";
    if (status === "PMC Managed" || status === "RWA Managed") return "tag--status-rwa";
    return "tag--status-adopted";
  }

  function conditionTagClass(cond) {
    if (cond === "Good" || cond === "Better") return "tag--cond-good";
    if (cond === "Average") return "tag--cond-avg";
    if (cond === "Bad") return "tag--cond-bad";
    return "tag--cond-unknown";
  }

  function maintainedTagClass(m) {
    if (m === "PMC") return "tag--maint-pmc";
    if (m === "MCL") return "tag--maint-mcl";
    if (m === "Unattended") return "tag--maint-unattended";
    if (m === "FOC") return "tag--maint-foc";
    if (m === "Under Construction") return "tag--maint-uc";
    return "";
  }

  function escapeHtml(str) {
    if (str == null) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function displayStatusLabel(s) {
    if (s.maintained_by === "Under Construction") return "Under Construction";
    if (s.maintained_by === "FOC") return "Adopted (FOC)";
    return s.status;
  }

  /* ---- Cards ---------------------------------------------------------- */

  function renderCardList() {
    if (!FILTERED_SITES.length) {
      renderEmptyState();
      return;
    }

    const frag = document.createDocumentFragment();

    for (const s of visibleSlice()) {
      const card = document.createElement("button");
      card.type = "button";
      card.className =
        "site-card site-card--zone-" + s.zone + (s.id === selectedId ? " is-selected" : "");
      card.dataset.id = s.id;
      card.setAttribute(
        "aria-label",
        s.name + ", " + s.id + ", " + displayStatusLabel(s) +
          (s.agency ? ", managed by " + s.agency : "") +
          ", Zone " + s.zone + (s.ward ? ", Ward " + s.ward : "") +
          ". Open asset dossier and Expression of Interest."
      );

      const top = document.createElement("div");
      top.className = "site-card__top";

      const id = document.createElement("span");
      id.className = "site-card__id";
      id.textContent = s.id;

      const status = document.createElement("span");
      status.className = "tag tag--status " + statusTagClass(s.status);
      status.textContent = displayStatusLabel(s);

      top.append(id, status);

      const name = document.createElement("span");
      name.className = "site-card__name";
      name.textContent = s.name;

      const agencyRow = document.createElement("div");
      agencyRow.className = "site-card__agency";
      const agencyLabel = document.createElement("span");
      agencyLabel.className = "site-card__agency-label";
      agencyLabel.textContent = (s.maintained_by || "Authority") + ": ";
      const agencyName = document.createElement("span");
      agencyName.className = "site-card__agency-name";
      agencyName.textContent = s.agency || s.maintained_by || "—";
      agencyRow.append(agencyLabel, agencyName);

      const meta = document.createElement("div");
      meta.className = "site-card__meta";
      meta.append(
        tag("tag tag--zone", "Zone " + s.zone),
        ...(s.ward ? [tag("tag tag--ward", "Ward " + s.ward)] : []),
        ...(s.constituency ? [tag("tag", s.constituency)] : []),
        tag("tag " + conditionTagClass(s.condition), s.condition || "Not Recorded"),
        tag("site-card__area", formatArea(s))
      );

      // Card action footer: quick locate on map + view dossier
      const actions = document.createElement("div");
      actions.className = "site-card__actions";

      const btnLocate = document.createElement("span");
      if (s.coords_valid === false) {
        btnLocate.className = "btn-locate-action is-disabled";
        btnLocate.innerHTML = '<svg aria-hidden="true" focusable="false"><use href="#i-info"></use></svg><span>Location pending</span>';
      } else {
        btnLocate.className = "btn-locate-action";
        btnLocate.innerHTML = '<svg aria-hidden="true" focusable="false"><use href="#i-map"></use></svg><span>Locate on Map</span>';
      }
      btnLocate.addEventListener("click", (e) => {
        e.stopPropagation();
        focusSiteOnMap(s);
      });

      const btnDossier = document.createElement("span");
      btnDossier.className = "btn-card-dossier";
      btnDossier.textContent = "View dossier →";

      actions.append(btnLocate, btnDossier);
      card.append(top, name, agencyRow, meta, actions);
      frag.appendChild(card);
    }

    els.siteList.replaceChildren(frag);
  }

  function tag(className, text) {
    const el = document.createElement("span");
    el.className = className;
    el.textContent = text;
    return el;
  }

  function renderEmptyState() {
    const wrap = document.createElement("div");
    wrap.className = "empty-state";
    wrap.innerHTML =
      '<svg aria-hidden="true" focusable="false"><use href="#i-search"></use></svg>' +
      "<h3>No municipal sites match these criteria</h3>" +
      "<p>Try clearing a filter, or search for a different ward number or locality.</p>";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn--primary";
    btn.textContent = "Reset all filters";
    btn.addEventListener("click", resetAllFilters);
    wrap.appendChild(btn);

    els.siteList.replaceChildren(wrap);
    if (els.tableBody) els.tableBody.replaceChildren();
    if (els.gisSplitList) els.gisSplitList.replaceChildren(wrap.cloneNode(true));
  }

  /* ---- Split List ----------------------------------------------------- */

  function renderSplitList() {
    if (!els.gisSplitList) return;

    const listSites = mapLayerFilteredSites();

    if (els.gisSplitCount) {
      els.gisSplitCount.textContent =
        listSites.length.toLocaleString("en-IN") + " park" + (listSites.length === 1 ? "" : "s") +
        (selectedMapLayer !== "ALL" ? " (" + selectedMapLayer + ")" : " in view");
    }

    if (!listSites.length) {
      els.gisSplitList.innerHTML =
        '<div style="text-align:center;padding:2rem 1rem;color:var(--ink-2);">' +
        '<p>No parks match current filters and map view.</p>' +
        '</div>';
      return;
    }

    const frag = document.createDocumentFragment();

    for (const s of listSites.slice(0, renderLimit)) {
      const card = document.createElement("div");
      card.className =
        "gis-split-card gis-split-card--zone-" + s.zone + (s.id === selectedId ? " is-active-site" : "");
      card.dataset.id = s.id;
      card.id = "split-card-" + s.id;

      const top = document.createElement("div");
      top.className = "gis-split-card__top";
      top.innerHTML =
        '<span class="tag tag--status ' + statusTagClass(s.status) + '">' + escapeHtml(displayStatusLabel(s)) + '</span>' +
        '<span class="tag tag--zone">Zone ' + escapeHtml(s.zone) + (s.ward ? ' · W' + escapeHtml(s.ward) : '') + '</span>';

      const name = document.createElement("span");
      name.className = "gis-split-card__name";
      name.textContent = s.name;

      const agency = document.createElement("div");
      agency.className = "gis-split-card__agency";
      agency.textContent = "Agency: " + (s.agency || s.maintained_by || "—");

      const meta = document.createElement("div");
      meta.className = "gis-split-card__meta";
      meta.innerHTML =
        '<span>' + escapeHtml(formatArea(s)) + '</span> · ' +
        '<span>' + escapeHtml(s.constituency || "—") + '</span> · ' +
        '<span>' + escapeHtml(s.condition || "Not Recorded") + '</span>';

      const actions = document.createElement("div");
      actions.className = "gis-split-card__actions";

      const btnLocate = document.createElement("button");
      btnLocate.type = "button";
      btnLocate.className = "btn-locate-action" + (s.coords_valid === false ? " is-disabled" : "");
      btnLocate.innerHTML = s.coords_valid === false
        ? '<svg aria-hidden="true" focusable="false"><use href="#i-info"></use></svg><span>Pending</span>'
        : '<svg aria-hidden="true" focusable="false"><use href="#i-pin"></use></svg><span>Focus Map</span>';
      btnLocate.addEventListener("click", (e) => {
        e.stopPropagation();
        focusSiteOnMap(s);
      });

      const btnDossier = document.createElement("button");
      btnDossier.type = "button";
      btnDossier.className = "btn-card-dossier";
      btnDossier.textContent = "View dossier →";
      btnDossier.addEventListener("click", (e) => {
        e.stopPropagation();
        openModal(s.id);
      });

      actions.append(btnLocate, btnDossier);
      card.append(top, name, agency, meta, actions);

      card.addEventListener("click", () => {
        focusSiteOnMap(s);
      });

      frag.appendChild(card);
    }

    els.gisSplitList.replaceChildren(frag);
  }

  /* ---- Table ---------------------------------------------------------- */

  const TABLE_COLUMNS = [
    "MCL ID", "Park name & address", "Constituency", "Zone / Ward",
    "Area", "Maintaining agency", "Condition", "Status", "Action",
  ];

  function renderTableList() {
    if (!els.tableBody) return;

    if (!FILTERED_SITES.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = TABLE_COLUMNS.length;
      td.style.textAlign = "center";
      td.style.padding = "2rem 1rem";
      td.textContent = "No records match the current filter selection.";
      tr.appendChild(td);
      els.tableBody.replaceChildren(tr);
      return;
    }

    const frag = document.createDocumentFragment();

    for (const s of visibleSlice()) {
      const tr = document.createElement("tr");
      if (s.id === selectedId) tr.classList.add("is-selected");

      const tdId = document.createElement("td");
      tdId.className = "cell-id";
      tdId.dataset.label = TABLE_COLUMNS[0];
      tdId.textContent = s.id;

      const tdName = document.createElement("td");
      tdName.className = "cell-name";
      tdName.dataset.label = TABLE_COLUMNS[1];
      const nameDiv = document.createElement("div");
      nameDiv.textContent = s.name;
      tdName.appendChild(nameDiv);
      if (s.address && s.address.toLowerCase() !== (s.name || "").toLowerCase()) {
        const addrDiv = document.createElement("div");
        addrDiv.className = "cell-sub";
        addrDiv.textContent = s.address;
        tdName.appendChild(addrDiv);
      }

      const tdConst = document.createElement("td");
      tdConst.dataset.label = TABLE_COLUMNS[2];
      tdConst.textContent = s.constituency || "—";

      const tdZW = document.createElement("td");
      tdZW.dataset.label = TABLE_COLUMNS[3];
      tdZW.textContent = "Zone " + s.zone + (s.ward ? " · W" + s.ward : "");

      const tdArea = document.createElement("td");
      tdArea.className = "cell-area";
      tdArea.dataset.label = TABLE_COLUMNS[4];
      tdArea.textContent = formatArea(s);

      const tdAgency = document.createElement("td");
      tdAgency.className = "cell-agency";
      tdAgency.dataset.label = TABLE_COLUMNS[5];
      const agMain = document.createElement("div");
      agMain.textContent = s.agency || s.maintained_by || "—";
      const agSub = document.createElement("div");
      agSub.className = "cell-sub";
      agSub.textContent = s.maintained_by || "";
      tdAgency.append(agMain, agSub);

      const tdCond = document.createElement("td");
      tdCond.dataset.label = TABLE_COLUMNS[6];
      tdCond.appendChild(tag("tag " + conditionTagClass(s.condition), s.condition || "Not Recorded"));

      const tdStatus = document.createElement("td");
      tdStatus.dataset.label = TABLE_COLUMNS[7];
      tdStatus.appendChild(tag("tag tag--status " + statusTagClass(s.status), displayStatusLabel(s)));

      const tdAction = document.createElement("td");
      tdAction.className = "cell-action";
      tdAction.dataset.label = TABLE_COLUMNS[8];

      const btnLocate = document.createElement("button");
      btnLocate.type = "button";
      btnLocate.className = "btn-locate-action" + (s.coords_valid === false ? " is-disabled" : "");
      btnLocate.style.marginRight = "0.375rem";
      btnLocate.dataset.id = s.id;
      btnLocate.innerHTML = s.coords_valid === false
        ? '<svg aria-hidden="true" focusable="false"><use href="#i-info"></use></svg> <span>Pending</span>'
        : '<svg aria-hidden="true" focusable="false"><use href="#i-pin"></use></svg> <span>Locate</span>';
      btnLocate.addEventListener("click", (e) => {
        e.stopPropagation();
        focusSiteOnMap(s);
      });

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-table-action";
      btn.dataset.id = s.id;
      btn.textContent = "Dossier";
      btn.setAttribute("aria-label", "View dossier and apply for " + s.name);

      tdAction.append(btnLocate, btn);
      tr.append(tdId, tdName, tdConst, tdZW, tdArea, tdAgency, tdCond, tdStatus, tdAction);

      frag.appendChild(tr);
    }

    els.tableBody.replaceChildren(frag);
  }

  /* ---- Load more ------------------------------------------------------ */

  function renderLoadMore() {
    if (!els.loadMoreWrap) return;

    const remaining = FILTERED_SITES.length - renderLimit;
    if (remaining <= 0) {
      if (FILTERED_SITES.length > RENDER_CHUNK) {
        els.loadMoreWrap.innerHTML =
          '<p class="load-more-done">Showing all ' +
          FILTERED_SITES.length.toLocaleString("en-IN") + " municipal sites</p>";
      } else {
        els.loadMoreWrap.replaceChildren();
      }
      return;
    }

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn--ghost btn--sm";
    btn.id = "loadMoreBtn";
    btn.textContent =
      "Show " + Math.min(RENDER_CHUNK, remaining) + " more · " +
      remaining.toLocaleString("en-IN") + " remaining";
    btn.addEventListener("click", () => {
      /* Note where the new content starts so keyboard users are not
         dumped back at the top of the list. */
      const firstNewIndex = renderLimit;
      renderLimit += RENDER_CHUNK;
      renderViews();
      focusResultAt(firstNewIndex);
    });

    els.loadMoreWrap.replaceChildren(btn);
  }

  function focusResultAt(index) {
    const selector = currentView === "cards"
      ? ".site-card"
      : ".btn-table-action";
    const nodes = (currentView === "cards" ? els.siteList : els.tableBody)
      .querySelectorAll(selector);
    const target = nodes[index];
    if (target) target.focus({ preventScroll: false });
  }

  /* ---- Formatting ----------------------------------------------------- */

  function formatArea(siteOrSqm) {
    if (siteOrSqm && typeof siteOrSqm === "object") {
      if (siteOrSqm.area_raw) return siteOrSqm.area_raw;
      const sqm = siteOrSqm.area_sqm;
      if (sqm === 0) return "0 m²";
      if (typeof sqm !== "number" || !Number.isFinite(sqm)) return "—";
      const acres = sqm / SQM_PER_ACRE;
      return acres >= 0.1 ? acres.toFixed(2) + " ac" : Math.round(sqm) + " m²";
    }
    if (!siteOrSqm) return "—";
    const acres = siteOrSqm / SQM_PER_ACRE;
    return acres >= 0.1 ? acres.toFixed(2) + " ac" : Math.round(siteOrSqm) + " m²";
  }

  function debounce(fn, ms) {
    let t;
    return function () {
      const args = arguments;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(null, args), ms);
    };
  }

  /* ======================================================================
     06 · FILTER UI PLUMBING
     ====================================================================== */

  function populateConstituencyDropdown() {
    if (!els.constituencySelect) return;
    const counts = Object.create(null);
    for (const s of ALL_SITES) {
      if (s.constituency) counts[s.constituency] = (counts[s.constituency] || 0) + 1;
    }
    const sorted = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));
    const frag = document.createDocumentFragment();
    const all = document.createElement("option");
    all.value = "ALL";
    all.textContent = "All constituencies";
    frag.appendChild(all);
    for (const name of sorted) {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name + " (" + counts[name] + " park" + (counts[name] === 1 ? "" : "s") + ")";
      frag.appendChild(opt);
    }
    els.constituencySelect.replaceChildren(frag);
  }

  function updateFocalPointCounts() {
    const counts = {};
    for (const [key, cfg] of Object.entries(FOCAL_POINT_PHASES)) {
      counts[key] = ALL_SITES.filter((s) => cfg.wards.includes(s.ward)).length;
    }
    document.querySelectorAll("[data-fp-count]").forEach((el) => {
      const key = el.dataset.fpCount;
      if (counts[key] !== undefined) el.textContent = counts[key].toLocaleString("en-IN");
    });
    if (els.focalPointSelect) {
      Array.from(els.focalPointSelect.options).forEach((opt) => {
        if (opt.value === "ALL") return;
        const cfg = FOCAL_POINT_PHASES[opt.value];
        if (cfg && counts[opt.value] !== undefined) {
          opt.textContent = cfg.label + ": " + counts[opt.value].toLocaleString("en-IN");
        }
      });
    }
  }

  function syncFocalPointUI() {
    if (els.focalPointSelect) els.focalPointSelect.value = selectedFocalPoint;
    if (els.focalPointChips) {
      els.focalPointChips.querySelectorAll(".fp-chip").forEach((btn) => {
        const active = btn.dataset.fp === selectedFocalPoint;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }
  }

  function setFocalPointFilter(value) {
    selectedFocalPoint = value || "ALL";
    if (selectedFocalPoint !== "ALL") {
      selectedWard = "ALL";
      if (els.wardSelect) els.wardSelect.value = "ALL";
      selectedId = null;
    }
    syncFocalPointUI();
    applyFilters();
  }

  function updateConditionDropdownCounts() {
    if (!els.conditionSelect) return;
    const counts = Object.create(null);
    for (const s of ALL_SITES) {
      const k = s.condition || "Not Recorded";
      counts[k] = (counts[k] || 0) + 1;
    }
    Array.from(els.conditionSelect.options).forEach((opt) => {
      if (opt.value === "ALL") return;
      const n = counts[opt.value] || 0;
      opt.textContent = opt.value + " (" + n + ")";
    });
  }

  function populateWardDropdown() {
    const wardCounts = Object.create(null);
    for (const s of ALL_SITES) {
      if (s.ward) wardCounts[s.ward] = (wardCounts[s.ward] || 0) + 1;
    }

    const sortedWards = Object.keys(wardCounts).map(Number).sort((a, b) => a - b);

    const frag = document.createDocumentFragment();
    const all = document.createElement("option");
    all.value = "ALL";
    all.textContent = "All wards";
    frag.appendChild(all);

    for (const w of sortedWards) {
      const opt = document.createElement("option");
      opt.value = String(w);
      opt.textContent =
        "Ward " + w + " (" + wardCounts[w] + " park" + (wardCounts[w] === 1 ? "" : "s") + ")";
      frag.appendChild(opt);
    }
    els.wardSelect.replaceChildren(frag);
  }

  /** Recomputes the headline figures from the dataset and hands the real
      values to the count-up animation via data-count-to. */
  function updateStatistics() {
    let available = 0, pmc = 0, adopted = 0, totalSqm = 0;

    for (const s of ALL_SITES) {
      if (s.status === "Available") available++;
      else if (s.status === "PMC Managed") pmc++;
      else if (s.status === "Adopted") adopted++;
      if (typeof s.area_sqm === "number") totalSqm += s.area_sqm;
    }

    setStat(els.statTotal, ALL_SITES.length, 0);
    setStat(els.statAvailable, available, 0);
    setStat(els.statRwa, pmc, 0);
    setStat(els.statAdopted, adopted, 0);
    setStat(els.statArea, totalSqm / SQM_PER_ACRE, 1);
  }

  function setStat(el, value, decimals) {
    if (!el) return;
    el.dataset.countTo = String(value);
    if (decimals > 0) el.dataset.countDecimals = String(decimals);
    el.textContent = decimals > 0 ? value.toFixed(decimals) : value.toLocaleString("en-IN");
  }

  function updateStatusCounts() {
    const counts = { ALL: ALL_SITES.length, Available: 0, "PMC Managed": 0, Adopted: 0 };
    for (const s of ALL_SITES) {
      if (counts[s.status] !== undefined) counts[s.status]++;
    }
    document.querySelectorAll("[data-count-for]").forEach((el) => {
      const key = el.dataset.countFor;
      if (counts[key] !== undefined) el.textContent = counts[key].toLocaleString("en-IN");
    });
  }

  /** Dismissible summary of the active filters. */
  function renderActiveFilters(isFiltered) {
    if (!els.activeFilters) return;
    if (!isFiltered) {
      els.activeFilters.replaceChildren();
      return;
    }

    const chips = [];
    const q = els.searchInput.value.trim();
    if (q) chips.push({ label: '“' + q + '”', clear: () => { els.searchInput.value = ""; els.searchClear.hidden = true; } });
    if (selectedStatus !== "ALL") chips.push({ label: selectedStatus, clear: () => { selectedStatus = "ALL"; setStatusChecked("ALL"); } });
    if (selectedFocalPoint !== "ALL") {
      const fpCfg = FOCAL_POINT_PHASES[selectedFocalPoint];
      chips.push({
        label: fpCfg ? fpCfg.shortLabel : "Focal Point",
        clear: () => { selectedFocalPoint = "ALL"; syncFocalPointUI(); },
      });
    }
    if (selectedZone !== "ALL") chips.push({ label: "Zone " + selectedZone, clear: () => { selectedZone = "ALL"; els.zoneSelect.value = "ALL"; } });
    if (selectedConstituency !== "ALL") chips.push({ label: selectedConstituency, clear: () => { selectedConstituency = "ALL"; if (els.constituencySelect) els.constituencySelect.value = "ALL"; } });
    if (selectedWard !== "ALL") chips.push({ label: "Ward " + selectedWard, clear: () => { selectedWard = "ALL"; els.wardSelect.value = "ALL"; } });
    if (selectedCondition !== "ALL") chips.push({ label: "Condition: " + selectedCondition, clear: () => { selectedCondition = "ALL"; if (els.conditionSelect) els.conditionSelect.value = "ALL"; } });

    const frag = document.createDocumentFragment();
    for (const c of chips) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-dismiss";
      btn.innerHTML = '<span class="x" aria-hidden="true">✕</span>';
      btn.prepend(document.createTextNode(c.label));
      btn.setAttribute("aria-label", "Remove filter: " + c.label);
      btn.addEventListener("click", () => { c.clear(); applyFilters(); });
      frag.appendChild(btn);
    }
    els.activeFilters.replaceChildren(frag);
  }

  function activeFilterCount() {
    let n = 0;
    if (els.searchInput.value.trim()) n++;
    if (selectedStatus !== "ALL") n++;
    if (selectedFocalPoint !== "ALL") n++;
    if (selectedZone !== "ALL") n++;
    if (selectedConstituency !== "ALL") n++;
    if (selectedWard !== "ALL") n++;
    if (selectedCondition !== "ALL") n++;
    return n;
  }

  function updateFilterCountBadge() {
    if (!els.filterCountBadge) return;
    const n = activeFilterCount();
    els.filterCountBadge.textContent = n ? String(n) : "";
  }

  /* ---- Status radiogroup ---------------------------------------------- */

  function setStatusChecked(status) {
    const tabs = els.statusTabs.querySelectorAll(".status-tab");
    tabs.forEach((t) => {
      const on = t.dataset.status === status;
      t.setAttribute("aria-checked", on ? "true" : "false");
      // Roving tabindex: only the checked radio is in the tab order.
      t.tabIndex = on ? 0 : -1;
    });
  }

  /** Arrow-key navigation, as required for role="radiogroup". */
  function onStatusKeydown(e) {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();

    const tabs = Array.from(els.statusTabs.querySelectorAll(".status-tab"));
    const current = tabs.findIndex((t) => t.getAttribute("aria-checked") === "true");
    const forward = e.key === "ArrowRight" || e.key === "ArrowDown";
    const next = (current + (forward ? 1 : -1) + tabs.length) % tabs.length;

    selectedStatus = tabs[next].dataset.status;
    setStatusChecked(selectedStatus);
    tabs[next].focus();
    applyFilters();
  }

  /* ---- View switch ---------------------------------------------------- */

  function switchView(viewName) {
    currentView = viewName;

    if (els.viewCardsBtn) els.viewCardsBtn.setAttribute("aria-pressed", viewName === "cards" ? "true" : "false");
    if (els.viewSplitBtn) els.viewSplitBtn.setAttribute("aria-pressed", viewName === "split" ? "true" : "false");
    if (els.viewMapBtn) els.viewMapBtn.setAttribute("aria-pressed", viewName === "map" ? "true" : "false");
    if (els.viewTableBtn) els.viewTableBtn.setAttribute("aria-pressed", viewName === "table" ? "true" : "false");

    if (els.resultsCardsPane) els.resultsCardsPane.hidden = viewName !== "cards";
    if (els.siteList) els.siteList.hidden = viewName !== "cards";
    if (els.tableContainer) els.tableContainer.hidden = viewName !== "table";
    if (els.gisArea) els.gisArea.hidden = viewName !== "split" && viewName !== "map";

    if (els.gisSplitLayout && els.gisSplitListPane) {
      if (viewName === "split") {
        els.gisSplitLayout.classList.remove("is-full-map");
        els.gisSplitListPane.hidden = false;
      } else if (viewName === "map") {
        els.gisSplitLayout.classList.add("is-full-map");
        els.gisSplitListPane.hidden = true;
      }
    }

    renderViews();

    if (viewName === "split" || viewName === "map") {
      if (!map) {
        initGis();
      } else if (map.invalidateSize) {
        map.invalidateSize();
      }
      setTimeout(() => {
        if (!map) initGis();
        else if (map.invalidateSize) map.invalidateSize();
      }, 80);
    }
  }

  /**
   * Directly unclusters and opens the pin-pointed popup for a site on the first go.
   */
  function focusAndOpenPopup(site) {
    if (!site || !map) return;
    const marker = markersById[site.id];
    if (!marker) return;

    if (map.invalidateSize) {
      map.invalidateSize();
    }

    // Ensure marker is present in cluster or map layer
    if (markerCluster && !markerCluster.hasLayer(marker)) {
      markerCluster.addLayer(marker);
    } else if (!markerCluster && !map.hasLayer(marker)) {
      map.addLayer(marker);
    }

    const doOpen = () => {
      setTimeout(() => {
        if (marker && marker.openPopup) {
          marker.openPopup();
        }
      }, 40);
    };

    if (markerCluster && typeof markerCluster.zoomToShowLayer === "function") {
      markerCluster.zoomToShowLayer(marker, () => {
        if (map.getZoom() < 16) {
          map.setView([site.lat, site.lng], 16, { animate: false });
        } else {
          map.panTo([site.lat, site.lng], { animate: false });
        }
        doOpen();
      });
    } else {
      map.setView([site.lat, site.lng], 16, { animate: false });
      doOpen();
    }
  }

  function focusSiteOnMap(site) {
    if (!site) return;
    if (site.coords_valid === false) {
      showToast("Coordinates for " + site.name + " are pending verification.", "warn");
      return;
    }
    selectedId = site.id;

    // If the active map layer chip would hide this site, switch to ALL so it shows immediately
    if (selectedMapLayer !== "ALL" && site.maintained_by !== selectedMapLayer) {
      selectedMapLayer = "ALL";
      syncMapLayerChipUI();
      renderMapMarkers();
    }

    const needsViewSwitch = currentView !== "split" && currentView !== "map";
    if (needsViewSwitch) {
      switchView("split");
    }

    if (!map) {
      initGis();
    }

    // Scroll to the map stage on mobile so the map and popup are immediately visible
    const targetScroll =
      window.innerWidth <= 1024
        ? (document.getElementById("mapStage") || document.getElementById("registry"))
        : (document.getElementById("registry") || document.getElementById("gisSplitLayout"));

    if (targetScroll) {
      targetScroll.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    // Highlight split card if split list is present
    const highlightCard = () => {
      const cardEl = document.getElementById("split-card-" + site.id);
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        document.querySelectorAll(".gis-split-card").forEach((c) => c.classList.remove("is-active-site"));
        cardEl.classList.add("is-active-site");
      }
    };
    highlightCard();

    const delay = needsViewSwitch ? 140 : 30;

    setTimeout(() => {
      focusAndOpenPopup(site);
      highlightCard();
    }, delay);

    // Safety fallback: ensure popup is open after any layout transitions settle
    setTimeout(() => {
      const marker = markersById[site.id];
      if (marker && (!marker.isPopupOpen || !marker.isPopupOpen())) {
        focusAndOpenPopup(site);
      }
    }, delay + 350);
  }

  /* ---- Mobile filter bottom sheet ------------------------------------- */

  let lastFilterTrigger = null;

  function openFilterSheet() {
    if (!els.filtersPanel) return;
    lastFilterTrigger = document.activeElement;

    els.filtersScrim.hidden = false;
    // Next frame, so the transition has a start state to animate from.
    requestAnimationFrame(() => els.filtersScrim.classList.add("is-open"));
    els.filtersPanel.classList.add("is-open");
    els.filtersOpenBtn.setAttribute("aria-expanded", "true");
    els.filtersApplyBtn.hidden = false;
    document.body.classList.add("is-locked");

    els.searchInput.focus({ preventScroll: true });
  }

  function closeFilterSheet() {
    if (!els.filtersPanel) return;

    els.filtersScrim.classList.remove("is-open");
    els.filtersPanel.classList.remove("is-open");
    els.filtersOpenBtn.setAttribute("aria-expanded", "false");
    els.filtersApplyBtn.hidden = true;
    document.body.classList.remove("is-locked");

    // Keep the scrim in the DOM until it has faded out.
    const hideScrim = () => { els.filtersScrim.hidden = true; };
    if (window.Motion && window.Motion.prefersReducedMotion) hideScrim();
    else setTimeout(hideScrim, 260);

    if (lastFilterTrigger && document.contains(lastFilterTrigger)) {
      lastFilterTrigger.focus({ preventScroll: true });
    }
    lastFilterTrigger = null;
  }

  function isFilterSheetOpen() {
    return !!els.filtersPanel && els.filtersPanel.classList.contains("is-open");
  }


  /* ======================================================================
     08 · LEAFLET & GIS GEOSPATIAL MAP
     ====================================================================== */

  const ZONE_COLORS = { A: "#1B5A39", B: "#A94E28", C: "#1E5E7E", D: "#6B4E8F" };
  const MAINT_COLORS = {
    MCL: "#1B5A39",
    PMC: "#1E4E7E",
    Unattended: "#B45309",
    FOC: "#A94E28",
    "Under Construction": "#6B4E8F",
  };
  const MAINT_CODES = {
    MCL: "M",
    PMC: "P",
    Unattended: "!",
    FOC: "A",
    "Under Construction": "U",
  };
  const COND_COLORS = {
    Good: "#1B5A39",
    Better: "#0F766E",
    Average: "#B45309",
    Bad: "#B91C1C",
    "Not Recorded": "#64748B",
  };
  const COND_CODES = {
    Good: "G",
    Better: "+",
    Average: "~",
    Bad: "B",
    "Not Recorded": "?",
  };

  function mapLayerFilteredSites() {
    if (selectedMapLayer === "ALL") return FILTERED_SITES;
    return FILTERED_SITES.filter((s) => s.maintained_by === selectedMapLayer);
  }

  function updateMapLayerCounts() {
    const counts = {
      ALL: FILTERED_SITES.length,
      MCL: 0,
      PMC: 0,
      Unattended: 0,
      FOC: 0,
      "Under Construction": 0,
    };
    let pendingCoords = 0;
    for (const s of FILTERED_SITES) {
      if (counts[s.maintained_by] !== undefined) counts[s.maintained_by]++;
      if (s.coords_valid === false) pendingCoords++;
    }
    const set = (id, val) => {
      const el = byId(id);
      if (el) el.textContent = val.toLocaleString("en-IN");
    };
    set("mlcAll", counts.ALL);
    set("mlcMcl", counts.MCL);
    set("mlcPmc", counts.PMC);
    set("mlcUnattended", counts.Unattended);
    set("mlcFoc", counts.FOC);
    set("mlcUc", counts["Under Construction"]);

    if (els.gisPendingNote) {
      els.gisPendingNote.textContent = pendingCoords > 0
        ? pendingCoords + " park" + (pendingCoords === 1 ? "" : "s") + " pending GPS verification (shown in list/table only)."
        : "";
    }
  }

  function syncMapLayerChipUI() {
    if (!els.mapLayerBar) return;
    els.mapLayerBar.querySelectorAll("[data-map-layer]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.mapLayer === selectedMapLayer);
    });
  }

  function syncMapColorBtnUI() {
    [els.mapColorZoneBtn, els.mapColorMaintBtn, els.mapColorCondBtn].forEach((btn) => {
      if (!btn) return;
      btn.setAttribute("aria-pressed", btn.dataset.mode === mapColorMode ? "true" : "false");
    });
  }

  function renderMapLegend() {
    if (!els.mapLegend) return;
    let items = [];
    if (mapColorMode === "zone") {
      items = [
        { color: ZONE_COLORS.A, label: "Zone A" },
        { color: ZONE_COLORS.B, label: "Zone B" },
        { color: ZONE_COLORS.C, label: "Zone C" },
        { color: ZONE_COLORS.D, label: "Zone D" },
      ];
    } else if (mapColorMode === "condition") {
      items = [
        { color: COND_COLORS.Good, label: "Good" },
        { color: COND_COLORS.Better, label: "Better" },
        { color: COND_COLORS.Average, label: "Average" },
        { color: COND_COLORS.Bad, label: "Bad" },
        { color: COND_COLORS["Not Recorded"], label: "Not Recorded" },
      ];
    } else {
      items = [
        { color: MAINT_COLORS.MCL, label: "MCL (Available)" },
        { color: MAINT_COLORS.PMC, label: "PMC Managed" },
        { color: MAINT_COLORS.Unattended, label: "Unattended" },
        { color: MAINT_COLORS.FOC, label: "Adopted (FOC)" },
        { color: MAINT_COLORS["Under Construction"], label: "Under Construction" },
      ];
    }
    els.mapLegend.innerHTML = items.map((it) =>
      `<span class="legend-chip"><span class="dot" style="background:${it.color}" aria-hidden="true"></span>${escapeHtml(it.label)}</span>`
    ).join("");
  }

  function createPinIcon(s) {
    let color = ZONE_COLORS[s.zone] || "#1B5A39";
    let label = s.zone || "?";
    if (mapColorMode === "maintained") {
      color = MAINT_COLORS[s.maintained_by] || "#1B5A39";
      label = MAINT_CODES[s.maintained_by] || "?";
    } else if (mapColorMode === "condition") {
      color = COND_COLORS[s.condition] || "#64748B";
      label = COND_CODES[s.condition] || "?";
    }
    const isAvail = s.status === "Available";
    const safeTitle = escapeHtml(s.name + " (" + s.id + "), " + (s.agency || s.maintained_by));
    const pinHtml =
      `<div class="mcl-map-pin ${isAvail && mapColorMode !== "maintained" ? "is-available" : ""}" style="background-color:${color}" title="${safeTitle}">` +
      `<span>${escapeHtml(label)}</span>` +
      `</div>`;
    return L.divIcon({
      className: "leaflet-custom-marker",
      html: pinHtml,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      popupAnchor: [0, -12],
    });
  }

  function initGis() {
    if (map) return;
    if (typeof L === "undefined" || !els.map) return;

    try {
      map = L.map(els.map, {
        center: [30.9010, 75.8573],
        zoom: 12,
        zoomControl: true,
        scrollWheelZoom: true,
      });

      // OpenStreetMap standard raster tiles (100% free, keyless, zero watermarks)
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
        maxZoom: 19,
      }).addTo(map);

      buildAllMarkers();
      renderMapMarkers();
    } catch (err) {
      console.error("GIS map failed to initialise", err);
    }
  }

  function buildAllMarkers() {
    if (!map || typeof L === "undefined") return;

    if (typeof L.markerClusterGroup === "function") {
      markerCluster = L.markerClusterGroup({
        maxClusterRadius: 36,
        showCoverageOnHover: false,
        disableClusteringAtZoom: 16,
        spiderfyOnMaxZoom: true,
      });
      map.addLayer(markerCluster);
    }

    for (const s of ALL_SITES) {
      if (s.coords_valid === false || typeof s.lat !== "number" || typeof s.lng !== "number") {
        continue;
      }

      const marker = L.marker([s.lat, s.lng], { icon: createPinIcon(s) });

      const popupContent =
        `<div class="gis-popup">` +
        `  <div class="gis-popup__head">` +
        `    <span class="tag tag--status ${statusTagClass(s.status)}">${escapeHtml(displayStatusLabel(s))}</span>` +
        `    <span class="gis-popup__id">${escapeHtml(s.id)}</span>` +
        `  </div>` +
        `  <h4 class="gis-popup__name">${escapeHtml(s.name)}</h4>` +
        `  <div class="gis-popup__agency">` +
        `    <strong>Agency:</strong> ${escapeHtml(s.agency || s.maintained_by || "—")}` +
        `  </div>` +
        `  <div class="gis-popup__meta">` +
        `    <span><strong>Zone:</strong> ${escapeHtml(s.zone)}</span>` +
        `    <span><strong>Ward:</strong> ${escapeHtml(s.ward || "—")}</span>` +
        `    <span><strong>Area:</strong> ${escapeHtml(formatArea(s))}</span>` +
        `    <span><strong>Condition:</strong> ${escapeHtml(s.condition || "—")}</span>` +
        `  </div>` +
        `  <div class="gis-popup__actions">` +
        `    <button type="button" class="btn btn--secondary btn--sm" onclick="window.__portalOpenModal('${escapeHtml(s.id)}')">` +
        `      Dossier` +
        `    </button>` +
        `    <button type="button" class="btn btn--primary btn--sm" onclick="window.__portalOpenEoi('${escapeHtml(s.id)}')">` +
        `      Adopt Park (EOI)` +
        `    </button>` +
        `  </div>` +
        `</div>`;

      marker.bindPopup(popupContent, { maxWidth: 290 });

      marker.on("click", () => {
        selectedId = s.id;
        const cardEl = document.getElementById("split-card-" + s.id);
        if (cardEl) {
          cardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
          document.querySelectorAll(".gis-split-card").forEach((c) => c.classList.remove("is-active-site"));
          cardEl.classList.add("is-active-site");
        }
      });

      markersById[s.id] = marker;
    }
  }

  function refreshMarkerIcons() {
    if (!map) return;
    for (const s of ALL_SITES) {
      const m = markersById[s.id];
      if (m) m.setIcon(createPinIcon(s));
    }
  }

  function renderMapMarkers() {
    if (!map) return;

    const sitesToShow = mapLayerFilteredSites().filter(
      (s) => s.coords_valid !== false && markersById[s.id]
    );

    if (markerCluster) {
      markerCluster.clearLayers();
      markerCluster.addLayers(sitesToShow.map((s) => markersById[s.id]));
    } else {
      for (const id in markersById) {
        map.removeLayer(markersById[id]);
      }
      sitesToShow.forEach((s) => map.addLayer(markersById[s.id]));
    }

    if (!selectedId && sitesToShow.length > 0 && sitesToShow.length < ALL_SITES.length) {
      const latlngs = sitesToShow.map((s) => [s.lat, s.lng]);
      if (latlngs.length > 0) {
        map.fitBounds(latlngs, { padding: [30, 30], maxZoom: 15 });
      }
    }
  }

  /* ======================================================================
     09 · DOSSIER MODAL
     ====================================================================== */

  const FOCUSABLE_SELECTOR = [
    "a[href]", "button:not([disabled])", "input:not([disabled])",
    "select:not([disabled])", "textarea:not([disabled])", "summary",
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");

  let lastModalTrigger = null;
  let modalCloseTimer = null;

  function openModal(id) {
    if (modalCloseTimer) {
      clearTimeout(modalCloseTimer);
      modalCloseTimer = null;
    }
    if (els.modalOverlay) els.modalOverlay.classList.remove("is-closing");

    selectedId = id;
    lastModalTrigger = document.activeElement;

    const site = id ? ALL_SITES.find((s) => s.id === id) : null;

    if (site) {
      renderDossier(site);
      setTimeout(() => {
        if (miniMap) miniMap.invalidateSize();
      }, 60);
    } else {
      renderGeneralEoi();
    }

    if (els.interestForm) els.interestForm.hidden = false;
    if (els.modalSuccessCard) els.modalSuccessCard.hidden = true;
    toggleCustomThemeInput();

    // If user clicked a theme chip/card before selecting a park, pre-select that theme now.
    if (site && pendingTheme && els.themeSelect) {
      els.themeSelect.value = pendingTheme;
      if (els.themeSelect.value !== pendingTheme) {
        els.themeSelect.value = "Other Custom Theme";
      }
      toggleCustomThemeInput();
      // Dismiss the hint banner since the theme is now applied.
      const banner = document.getElementById("themeHintBanner");
      if (banner) banner.hidden = true;
      pendingTheme = null;
    }

    els.modalOverlay.hidden = false;
    document.body.classList.add("is-locked");

    // Reflect selection in whichever view is showing.
    renderViews();

    // Focus the dialog itself, not the first field: announcing the form's
    // title before its inputs gives context.
    els.modalContainer.setAttribute("tabindex", "-1");
    els.modalContainer.focus({ preventScroll: true });

    document.addEventListener("keydown", onModalKeydown, true);
  }

  function renderDossier(site) {
    els.modalContainer.classList.remove("is-single-col");
    els.modalSiteBlock.hidden = false;

    els.modalId.textContent = "Municipal asset ID: " + site.id;
    els.modalTitle.textContent = site.name;

    els.modalStatusBadge.textContent = displayStatusLabel(site);
    els.modalStatusBadge.className = "tag tag--status " + statusTagClass(site.status);

    els.modalZone.textContent = "Zone " + site.zone;
    els.modalWard.textContent = site.ward ? "Ward " + site.ward : "Ward unspecified";
    if (els.modalConstituency) els.modalConstituency.textContent = site.constituency || "Constituency —";
    if (els.modalCondition) {
      els.modalCondition.textContent = "Condition: " + (site.condition || "Not Recorded");
      els.modalCondition.className = "tag " + conditionTagClass(site.condition);
    }

    if (els.modalAddress) els.modalAddress.textContent = site.address || "Not recorded";

    if (site.area_raw) {
      els.modalArea.textContent = site.area_raw + " (raw entry, unit pending verification)";
    } else if (typeof site.area_sqm === "number") {
      els.modalArea.textContent =
        Math.round(site.area_sqm).toLocaleString("en-IN") + " m² · " +
        (site.area_sqm / SQM_PER_ACRE).toFixed(2) + " acres";
    } else {
      els.modalArea.textContent = "Area not recorded";
    }

    if (els.modalMaintainedBy) els.modalMaintainedBy.textContent = site.maintained_by || "—";
    if (els.modalAgency) els.modalAgency.textContent = site.agency || site.maintained_by || "—";

    const hasValidCoords = site.coords_valid !== false && typeof site.lat === "number" && typeof site.lng === "number";
    if (hasValidCoords) {
      els.modalCoords.textContent =
        site.lat.toFixed(6) + "° N, " + site.lng.toFixed(6) + "° E";
      if (els.modalMapsLink) {
        els.modalMapsLink.hidden = false;
        els.modalMapsLink.href =
          "https://www.google.com/maps/search/?api=1&query=" + site.lat + "," + site.lng;
      }
      if (els.modalStreetViewLink) {
        els.modalStreetViewLink.href =
          "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=" + site.lat + "," + site.lng;
      }
      if (els.modalLocateGis) els.modalLocateGis.hidden = false;
      renderModalImagery(site);
      focusMapOn(site);
    } else {
      els.modalCoords.textContent =
        "Pending verification" + (site.lat != null && site.lng != null ? " (raw: " + site.lat + ", " + site.lng + ")" : "");
      if (els.modalMapsLink) els.modalMapsLink.hidden = true;
      if (els.modalStreetViewLink) els.modalStreetViewLink.hidden = true;
      if (els.modalLocateGis) els.modalLocateGis.hidden = true;
      renderModalImageryUnavailable();
    }

    els.siteOfInterest.value =
      site.name + " (" + site.id + " · Ward " + (site.ward || "—") + " · Zone " + site.zone + ")";

    els.formHeading.textContent = "Applicant & park adoption details";
    if (site.maintained_by === "Unattended") {
      els.formSubtext.textContent =
        "This park is currently unattended and open for priority CSR or business adoption.";
    } else if (site.maintained_by === "Under Construction") {
      els.formSubtext.textContent =
        "This park is currently under construction; advance expressions of interest are welcome.";
    } else if (site.status === "Available") {
      els.formSubtext.textContent =
        "This park is managed by MCL and is open for immediate CSR & business entity adoption.";
    } else if (site.status === "PMC Managed") {
      els.formSubtext.textContent =
        "This park is currently managed by " + (site.agency || "a PMC") +
        " under the Park Management Committee model. Co-development proposals are accepted.";
    } else {
      els.formSubtext.textContent =
        "This park is currently adopted (FOC) by " + (site.agency || "a partner agency") +
        ". Expressions for co-development or future renewal are accepted.";
    }

    // Populate complaint form context
    if (els.complaintParkId) els.complaintParkId.value = site.id;
    if (els.complaintParkName) els.complaintParkName.value = site.name;
  }

  function getMapsApiKey() {
    return (typeof GOOGLE_MAPS_API_KEY === "string" && GOOGLE_MAPS_API_KEY !== "your-restricted-key-here")
      ? GOOGLE_MAPS_API_KEY.trim()
      : "";
  }

  function focusMapOn(site) {
    if (!map || !site || typeof site.lat !== "number") return;
    if (typeof map.panTo === "function") {
      map.panTo([site.lat, site.lng]);
    }
  }

  let miniMap = null;
  let miniMapMarker = null;
  let currentModalSite = null;
  let currentImageryMode = "street";

  function updateModalMiniMap(site) {
    if (typeof L === "undefined") return;
    const container = document.getElementById("modalMiniMap");
    if (!container) return;

    if (!miniMap) {
      miniMap = L.map(container, {
        center: [site.lat, site.lng],
        zoom: 17,
        zoomControl: false,
        attributionControl: false,
        scrollWheelZoom: false,
        dragging: true,
      });

      // High-resolution Esri World Imagery (Satellite photography)
      L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 19, attribution: "Esri" }
      ).addTo(miniMap);

      miniMapMarker = L.circleMarker([site.lat, site.lng], {
        radius: 8,
        fillColor: "#10B981",
        color: "#ffffff",
        weight: 2,
        fillOpacity: 0.95,
      }).addTo(miniMap);
    } else {
      miniMap.setView([site.lat, site.lng], 17);
      if (miniMapMarker) miniMapMarker.setLatLng([site.lat, site.lng]);
    }

    setTimeout(() => {
      if (miniMap) miniMap.invalidateSize();
    }, 100);
    setTimeout(() => {
      if (miniMap) miniMap.invalidateSize();
    }, 280);
  }

  /**
   * Evaluates whether a site has confirmed Google Street View coverage.
   * Uses verified coverage flag from register data.
   */
  function siteHasStreetView(site) {
    if (!site) return false;
    if (typeof site.has_streetview === "boolean") {
      return site.has_streetview;
    }
    return false;
  }

  function setImageryMode(mode) {
    // Strict rule: if Street View is requested but not available for this site, force satellite mode
    if (mode === "street" && currentModalSite && !siteHasStreetView(currentModalSite)) {
      mode = "satellite";
    }

    currentImageryMode = mode;
    const badge = document.getElementById("modalImageryBadge");

    if (mode === "street") {
      if (els.tabStreetView) {
        els.tabStreetView.classList.add("is-active");
        els.tabStreetView.setAttribute("aria-selected", "true");
      }
      if (els.tabSatellite) {
        els.tabSatellite.classList.remove("is-active");
        els.tabSatellite.setAttribute("aria-selected", "false");
      }
      if (els.streetViewFrame) els.streetViewFrame.hidden = false;
      if (els.modalMiniMap) els.modalMiniMap.hidden = true;
      if (badge) badge.textContent = "Street View 360°";

      if (currentModalSite && els.streetViewFrame) {
        const targetSrc =
          "https://maps.google.com/maps?q=&layer=c&cbll=" +
          currentModalSite.lat + "," + currentModalSite.lng +
          "&cbp=11,0,0,0,0&output=svembed";
        if (els.streetViewFrame.src !== targetSrc) {
          els.streetViewFrame.src = targetSrc;
        }
      }
    } else {
      if (els.tabStreetView) {
        els.tabStreetView.classList.remove("is-active");
        els.tabStreetView.setAttribute("aria-selected", "false");
      }
      if (els.tabSatellite) {
        els.tabSatellite.classList.add("is-active");
        els.tabSatellite.setAttribute("aria-selected", "true");
      }
      if (els.streetViewFrame) {
        els.streetViewFrame.hidden = true;
        els.streetViewFrame.src = "about:blank";
      }
      if (els.modalMiniMap) {
        els.modalMiniMap.hidden = false;
        if (currentModalSite) updateModalMiniMap(currentModalSite);
      }
      if (badge) badge.textContent = "Satellite View";
    }
  }

  function renderModalImagery(site) {
    currentModalSite = site;
    const hasSV = siteHasStreetView(site);

    if (els.tabStreetView) {
      const labelSpan = els.tabStreetView.querySelector("span");
      if (hasSV) {
        els.tabStreetView.disabled = false;
        els.tabStreetView.classList.remove("is-disabled");
        els.tabStreetView.title = "Switch to 360° Street View";
        if (labelSpan) labelSpan.textContent = "Street View (360°)";
      } else {
        els.tabStreetView.disabled = true;
        els.tabStreetView.classList.add("is-disabled");
        els.tabStreetView.title = "Street View imagery is not available for this site";
        if (labelSpan) labelSpan.textContent = "Street View (Unavailable)";
      }
    }

    if (els.modalStreetViewLink) {
      els.modalStreetViewLink.hidden = !hasSV;
    }

    // STRICT RULE: If Street View is available -> Street View; otherwise -> Satellite View
    if (els.tabSatellite) {
      els.tabSatellite.disabled = false;
      els.tabSatellite.classList.remove("is-disabled");
    }
    setImageryMode(hasSV ? "street" : "satellite");
  }

  function renderModalImageryUnavailable() {
    currentModalSite = null;
    if (els.tabStreetView) {
      els.tabStreetView.disabled = true;
      els.tabStreetView.classList.add("is-disabled");
      els.tabStreetView.setAttribute("aria-selected", "false");
      els.tabStreetView.classList.remove("is-active");
    }
    if (els.tabSatellite) {
      els.tabSatellite.disabled = true;
      els.tabSatellite.classList.add("is-disabled");
      els.tabSatellite.setAttribute("aria-selected", "false");
      els.tabSatellite.classList.remove("is-active");
    }
    if (els.streetViewFrame) {
      els.streetViewFrame.hidden = true;
      els.streetViewFrame.src = "about:blank";
    }
    if (els.modalMiniMap) els.modalMiniMap.hidden = true;
    const badge = document.getElementById("modalImageryBadge");
    if (badge) badge.textContent = "Location Pending Verification";
  }

  function renderGeneralEoi() {
    els.modalContainer.classList.add("is-single-col");
    els.modalSiteBlock.hidden = true;
    els.formHeading.textContent = "General expression of interest (city-wide)";
    els.formSubtext.textContent =
      "Submit a city-wide greening proposal covering multiple wards or green corridors across Ludhiana. Open to corporates, MSMEs, traders, and organizations.";
    els.siteOfInterest.value =
      "General Expression of Interest (City-Wide / Multi-Site Green Initiative)";
  }

  function closeModal() {
    if (els.modalOverlay.hidden || els.modalOverlay.classList.contains("is-closing")) return;

    const finalize = () => {
      modalCloseTimer = null;
      els.modalOverlay.classList.remove("is-closing");
      els.modalOverlay.hidden = true;
      document.body.classList.remove("is-locked");
      document.removeEventListener("keydown", onModalKeydown, true);

      if (els.streetViewFrame) els.streetViewFrame.src = "about:blank";
      if (lastModalTrigger && document.contains(lastModalTrigger)) {
        lastModalTrigger.focus({ preventScroll: true });
      }
      lastModalTrigger = null;
    };

    if (window.Motion && window.Motion.prefersReducedMotion) {
      finalize();
    } else {
      els.modalOverlay.classList.add("is-closing");
      modalCloseTimer = setTimeout(finalize, 180);
    }
  }

  /** Escape to dismiss, Tab cycled within the dialog. */
  function onModalKeydown(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeModal();
      return;
    }
    if (e.key !== "Tab") return;

    const nodes = Array.from(
      els.modalContainer.querySelectorAll(FOCUSABLE_SELECTOR)
    ).filter((el) => el.offsetParent !== null || el === document.activeElement);

    if (!nodes.length) return;

    const first = nodes[0];
    const last = nodes[nodes.length - 1];

    if (e.shiftKey && (document.activeElement === first || document.activeElement === els.modalContainer)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function toggleCustomThemeInput() {
    if (!els.themeSelect || !els.customThemeWrap) return;
    const isOther = els.themeSelect.value === "Other Custom Theme" || els.themeSelect.value === "Custom Innovative Theme Concept";
    els.customThemeWrap.hidden = !isOther;
    if (els.customThemeName) {
      els.customThemeName.required = isOther;
      if (!isOther) {
        els.customThemeName.value = "";
      }
    }
  }

  /** Store the pending theme and scroll to the register so the user picks a park first. */
  function showThemeHint(theme) {
    pendingTheme = theme;
    const banner = document.getElementById("themeHintBanner");
    const nameEl = document.getElementById("themeHintName");
    if (banner && nameEl) {
      nameEl.textContent = theme;
      banner.hidden = false;
    }
    const registry = document.getElementById("registry");
    if (registry) {
      registry.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function openWithTheme(theme) {
    // If a specific park is already selected, open the modal and pre-select the theme directly.
    if (selectedId) {
      openModal(selectedId);
      if (!els.themeSelect) return;
      els.themeSelect.value = theme;
      if (els.themeSelect.value !== theme) {
        els.themeSelect.value = "Other Custom Theme";
      }
      toggleCustomThemeInput();
      if (els.themeSelect.value === "Other Custom Theme" && els.customThemeName) {
        setTimeout(() => els.customThemeName.focus(), 150);
      } else {
        els.themeSelect.focus({ preventScroll: false });
      }
    } else {
      // No park selected yet — guide user to the register first.
      showThemeHint(theme);
    }
  }

  /* ======================================================================
     10 · FORM CSR-1 / EOI SUBMISSION & DATABASE INTEGRATION
     ====================================================================== */

  let submitting = false;

  function generateAppRef(siteObj) {
    // Unambiguous alphabet (no 0/O or 1/I/L) so references are easy to read aloud.
    const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
    const randomCode = (len) => {
      const bytes = new Uint8Array(len);
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      let out = "";
      for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
      return out;
    };

    if (!siteObj) {
      return "MCL-GEN-" + randomCode(4);
    }

    const ward = siteObj.ward != null ? String(siteObj.ward) : "0";
    const srRaw = siteObj.sr_no != null
      ? String(siteObj.sr_no)
      : String(siteObj.id || "").replace(/\D/g, "");
    const sr = srRaw || "0";
    return "MCL-W" + ward + "-" + sr + "-" + randomCode(3);
  }

  async function submitToSupabase(payload) {
    if (typeof SUPABASE_URL !== "string" || !SUPABASE_URL.trim() ||
        typeof SUPABASE_ANON_KEY !== "string" || !SUPABASE_ANON_KEY.trim()) {
      return null;
    }

    const endpoint = SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/eoi_submissions";
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_ANON_KEY.trim(),
        "Authorization": "Bearer " + SUPABASE_ANON_KEY.trim(),
        "Content-Type": "application/json",
        "Prefer": "return=minimal"
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.warn("Supabase database error:", res.status, errText);
      throw new Error("Supabase insert returned status " + res.status);
    }

    // return=minimal responds with 201 Created and an empty body, so anon
    // does not need SELECT permission on eoi_submissions to submit an EOI.
    return true;
  }

  function renderSubmissionReceipt(data) {
    if (!els.modalSuccessCard) return;

    if (els.receiptRef) els.receiptRef.textContent = data.appRef;
    if (els.receiptTimestamp) els.receiptTimestamp.textContent = "Recorded on " + data.timestamp;
    if (els.receiptSite) els.receiptSite.textContent = data.site;
    if (els.receiptOrg) els.receiptOrg.textContent = data.org;
    if (els.receiptSignatory) els.receiptSignatory.textContent = data.signatory;
    if (els.receiptContact) els.receiptContact.textContent = data.contact;
    if (els.receiptTheme) els.receiptTheme.textContent = data.theme;

    const existingWarn = els.modalSuccessCard.querySelector(".receipt__upload-warn");
    if (existingWarn) existingWarn.remove();
    if (data.documentUploadFailed) {
      const recipient = (typeof CONTACT_EMAIL === "string" && CONTACT_EMAIL.trim())
        ? CONTACT_EMAIL.trim()
        : "the Horticulture Cell";
      const warn = document.createElement("div");
      warn.className = "receipt__note receipt__upload-warn";
      warn.setAttribute("role", "alert");
      warn.style.borderColor = "var(--terra-200)";
      warn.style.background = "var(--terra-100)";
      warn.style.color = "var(--terra-800)";
      warn.innerHTML =
        '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><circle cx="12" cy="16.2" r="0.9" fill="currentColor" stroke="none"/></svg>';
      const msg = document.createElement("p");
      msg.textContent =
        "Your proposal was saved, but the attached PDF (" + (data.documentFileName || "file") +
        ") could not be uploaded. Please email it to " + recipient +
        " quoting reference " + data.appRef + ".";
      warn.appendChild(msg);
      const refBox = els.modalSuccessCard.querySelector(".receipt__ref-box");
      if (refBox && refBox.parentNode) {
        refBox.parentNode.insertBefore(warn, refBox.nextSibling);
      } else {
        els.modalSuccessCard.appendChild(warn);
      }
    }

    const refInline = document.getElementById("receiptRefInline");
    if (refInline) refInline.textContent = data.appRef;

    if (els.interestForm) els.interestForm.hidden = true;
    els.modalSuccessCard.hidden = false;

    if (els.modalContainer) els.modalContainer.scrollTop = 0;
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    // 0. Anti-bot honeypot verification: silently drop automated bot spam
    const botTrap = document.getElementById("botField");
    if (botTrap && botTrap.value.trim() !== "") {
      console.warn("Automated bot submission dropped by honeypot.");
      submitting = true;
      els.submitBtn.classList.add("is-busy");
      els.submitBtn.setAttribute("aria-busy", "true");
      setTimeout(() => {
        submitting = false;
        els.submitBtn.classList.remove("is-busy");
        els.submitBtn.removeAttribute("aria-busy");
        showToast("Your expression of interest has been submitted.");
        closeModal();
      }, 500);
      return;
    }

    // 1. Strict Indian mobile phone validation (10 digits starting with 6, 7, 8, or 9)
    let phoneVal = els.contactPhone ? els.contactPhone.value.trim() : "";
    phoneVal = phoneVal.replace(/\s+/g, "").replace(/-/g, "");
    if (phoneVal.startsWith("+91")) phoneVal = phoneVal.slice(3);
    else if (phoneVal.startsWith("91") && phoneVal.length > 10) phoneVal = phoneVal.slice(2);
    else if (phoneVal.startsWith("0") && phoneVal.length > 10) phoneVal = phoneVal.slice(1);
    phoneVal = phoneVal.replace(/\D/g, "").slice(0, 10);
    if (els.contactPhone) els.contactPhone.value = phoneVal;

    if (!/^[6-9]\d{9}$/.test(phoneVal)) {
      if (els.contactPhone) {
        if (!phoneVal) {
          els.contactPhone.setCustomValidity("Please enter your 10-digit mobile number.");
        } else if (!/^[6-9]/.test(phoneVal)) {
          els.contactPhone.setCustomValidity("Indian mobile numbers must start with 6, 7, 8, or 9.");
        } else {
          els.contactPhone.setCustomValidity("Please enter a complete 10-digit Indian mobile number.");
        }
        els.contactPhone.reportValidity();
      }
      return;
    } else if (els.contactPhone) {
      els.contactPhone.setCustomValidity("");
    }

    // 2. Validate custom theme input if 'Other Custom Theme' is chosen
    const rawTheme = els.themeSelect ? els.themeSelect.value : "Standard Civic Beautification";
    const isOtherTheme = rawTheme === "Other Custom Theme" || rawTheme === "Custom Innovative Theme Concept";
    if (isOtherTheme && els.customThemeName && !els.customThemeName.value.trim()) {
      els.customThemeName.setCustomValidity("Please specify your proposed custom theme.");
      els.customThemeName.reportValidity();
      return;
    } else if (els.customThemeName) {
      els.customThemeName.setCustomValidity("");
    }

    // Let the browser surface its own validation messages for other fields first.
    if (!els.interestForm.checkValidity()) {
      els.interestForm.reportValidity();
      return;
    }

    submitting = true;
    els.submitBtn.classList.add("is-busy");
    els.submitBtn.setAttribute("aria-busy", "true");
    const originalLabel = els.submitBtnLabel.textContent;
    els.submitBtnLabel.textContent = "Recording in database…";

    const org = els.orgName.value.trim();
    const orgType = els.orgType ? els.orgType.value : "Corporate";
    const contact = els.contactName.value.trim();
    const role = els.contactRole.value.trim();
    const email = els.contactEmail.value.trim();
    const phone = "+91 " + phoneVal;
    const site = els.siteOfInterest.value.trim();

    let theme = rawTheme;
    if (isOtherTheme) {
      const customName = els.customThemeName ? els.customThemeName.value.trim() : "";
      theme = customName ? "Custom: " + customName : "Custom Innovative Concept";
    }
    const isPriorityTheme = rawTheme !== "Standard Civic Beautification";
    const budget = els.budgetRange ? els.budgetRange.value : "₹5L–10L";
    const tenure = els.proposedDuration ? els.proposedDuration.value : "3 Years";
    const message = els.contactMessage.value.trim();

    // 3. Server-side length enforcement (defence-in-depth against bypassed HTML maxlength)
    const lengthLimits = {
      org:     { val: org,     max: 200, label: "Organisation name" },
      contact: { val: contact, max: 100, label: "Contact person" },
      role:    { val: role,    max: 100, label: "Contact role" },
      email:   { val: email,   max: 254, label: "Email address" },
      message: { val: message, max: 1000, label: "Message" },
    };
    for (const [, { val, max, label }] of Object.entries(lengthLimits)) {
      if (val.length > max) {
        showToast(`${label} must be ${max} characters or fewer.`);
        submitting = false;
        els.submitBtn.classList.remove("is-busy");
        els.submitBtn.removeAttribute("aria-busy");
        els.submitBtnLabel.textContent = originalLabel;
        return;
      }
    }

    const scopes = [];
    document.querySelectorAll("input[name='scope[]']:checked").forEach((cb) => {
      scopes.push(cb.value);
    });

    const siteObj = selectedId ? ALL_SITES.find((s) => s.id === selectedId) : null;
    const appRef = generateAppRef(siteObj);

    // Optional document upload to Supabase Storage before DB insert
    let documentUrl = null;
    let documentUploadFailed = false;
    const attachedFileName = adoptionSelectedFile ? adoptionSelectedFile.name : null;
    if (adoptionSelectedFile) {
      els.submitBtnLabel.textContent = "Uploading document…";
      try {
        documentUrl = await uploadAdoptionDocument(adoptionSelectedFile, appRef);
        if (!documentUrl) {
          documentUploadFailed = true;
        }
      } catch (uploadErr) {
        documentUploadFailed = true;
        console.warn("Document upload error:", uploadErr);
      }
      els.submitBtnLabel.textContent = "Recording in database…";
    }

    const dbPayload = {
      application_reference: appRef,
      park_id: siteObj ? siteObj.id : null,
      park_name: siteObj ? siteObj.name : "City-Wide Green Initiative",
      zone: siteObj ? siteObj.zone : null,
      ward: siteObj && siteObj.ward ? String(siteObj.ward) : null,
      is_citywide: !siteObj,
      organization: org,
      org_type: orgType,
      contact_person: contact,
      contact_role: role,
      email: email,
      phone: phone,
      theme_concept: theme,
      is_priority_theme: isPriorityTheme,
      scope: scopes,
      budget_range: budget,
      adoption_tenure: tenure,
      message: message || null,
      document_url: documentUrl,
      status: "Submitted"
    };

    let supabaseSaved = false;

    // --- 1. Supabase PostgreSQL submission ------------------------------
    try {
      if (typeof SUPABASE_URL === "string" && SUPABASE_URL.trim() &&
          typeof SUPABASE_ANON_KEY === "string" && SUPABASE_ANON_KEY.trim()) {
        const saved = await submitToSupabase(dbPayload);
        if (saved) supabaseSaved = true;
      }
    } catch (dbErr) {
      console.warn("Supabase database insert could not complete, falling back:", dbErr);
    }

    // --- 2. Netlify Forms capture (fire and forget redundancy for Netlify hosting) ---
    if (window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
      try {
        const formData = new FormData(els.interestForm);
        formData.set("phone", phone);
        formData.append("application_reference", appRef);
        formData.append("is_priority_theme", isPriorityTheme ? "YES" : "NO");
        if (documentUrl) formData.append("document_url", documentUrl);
        fetch("/", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams(formData).toString(),
        }).catch(() => {});
      } catch (err) {
        /* Never block the applicant on the capture endpoint. */
      }
    }

    // --- 3. UI Resolution: Show Official Receipt if saved to Database ---
    if (supabaseSaved) {
      submitting = false;
      els.submitBtn.classList.remove("is-busy");
      els.submitBtn.removeAttribute("aria-busy");
      els.submitBtnLabel.textContent = originalLabel;
      clearAdoptionFile();

      renderSubmissionReceipt({
        appRef,
        site: siteObj ? siteObj.name + " (" + siteObj.id + ")" : "City-Wide Green Initiative",
        org: org + " (" + orgType + ")",
        signatory: contact + (role ? " (" + role + ")" : ""),
        contact: phone + " · " + email,
        theme: theme + " · Budget: " + budget + " · Tenure: " + tenure,
        timestamp: new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }),
        documentUploadFailed,
        documentFileName: attachedFileName
      });

      if (documentUploadFailed) {
        showToast(
          "Application " + appRef + " saved, but PDF upload failed. Please email your document quoting this reference.",
          "warn"
        );
      } else {
        showToast("✓ Application " + appRef + " submitted successfully. Your receipt is ready above.");
      }
      return;
    }

    // --- 4. Fallback (if Supabase not configured yet): mailto draft -----
    const subject =
      "[PARK ADOPTION / EOI] " + (isPriorityTheme ? "[PRIORITY THEME] " : "") +
      theme + " - " + org + " (" + orgType + ") [Ref " + appRef + "]";

    const body = [
      "===============================================================",
      "MUNICIPAL CORPORATION LUDHIANA - PARK ADOPTION & STEWARDSHIP (EOI)",
      "Estate & Horticulture Wing",
      "===============================================================",
      "Application Reference: " + appRef,
      "Date of Submission   : " + new Date().toLocaleString("en-IN"),
      "Review Priority      : " + (isPriorityTheme
        ? "HIGH PRIORITY (Theme-Based Innovation Allotment)"
        : "Standard Civic Review"),
      "",
      "1. APPLICANT DETAILS:",
      "   Organisation Name : " + org,
      "   Applicant Category: " + orgType,
      "   Authorized Person : " + contact + (role ? " (" + role + ")" : ""),
      "   Email Address     : " + email,
      "   Contact Number    : " + phone,
      "",
      "2. PROPOSAL & THEME DETAILS:",
      "   Subject Site / Ref: " + site,
      "   Theme Concept     : " + theme + (isPriorityTheme ? " [PRIORITY CONCEPT]" : ""),
      "   Proposed Scope    : " + (scopes.join(", ") || "General Maintenance & Greening"),
      "   Estimated Budget  : " + budget,
      "   Proposed Tenure   : " + tenure,
      "",
      "3. IMPLEMENTATION & CONCEPT NOTES:",
      "   " + (message || "Park greening & stewardship proposal as per MCL terms."),
      "",
      "---------------------------------------------------------------",
      "Declaration: The applicant confirms the submission is authentic and",
      "conforms to the MCL Public Park Adoption Policy.",
      "===============================================================",
    ].join("\n");

    const recipient = typeof CONTACT_EMAIL === "string" ? CONTACT_EMAIL : "";
    window.location.href =
      "mailto:" + recipient +
      "?subject=" + encodeURIComponent(subject) +
      "&body=" + encodeURIComponent(body);

    showToast("Adoption proposal " + appRef + " recorded. Opening email draft…");

    setTimeout(() => {
      submitting = false;
      els.submitBtn.classList.remove("is-busy");
      els.submitBtn.removeAttribute("aria-busy");
      els.submitBtnLabel.textContent = originalLabel;
      closeModal();
    }, 1200);
  }

  /* ======================================================================
     10B · ADOPTION FORM OPTIONAL DOCUMENT UPLOAD & STORAGE
     ====================================================================== */

  let adoptionSelectedFile = null;

  function showAdoptionFilePreview(file) {
    adoptionSelectedFile = file;
    if (!els.adoptionFilePreview) return;

    if (els.adoptionFileName) els.adoptionFileName.textContent = file.name;
    if (els.adoptionFileSize) {
      const sizeKB = (file.size / 1024).toFixed(1);
      els.adoptionFileSize.textContent = sizeKB > 1024
        ? (file.size / (1024 * 1024)).toFixed(2) + " MB"
        : sizeKB + " KB";
    }
    if (els.adoptionFileIcon) {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      els.adoptionFileIcon.innerHTML = isPdf
        ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>'
        : '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>';
    }
    els.adoptionFilePreview.hidden = false;
    els.adoptionFilePreview.style.display = "flex";
    els.adoptionFilePreview.classList.add("is-visible");
  }

  function clearAdoptionFile() {
    adoptionSelectedFile = null;
    if (els.adoptionFileInput) els.adoptionFileInput.value = "";
    if (els.adoptionFilePreview) {
      els.adoptionFilePreview.hidden = true;
      els.adoptionFilePreview.style.display = "none";
      els.adoptionFilePreview.classList.remove("is-visible");
    }
  }

  function validateAdoptionFile(file) {
    const MAX_SIZE = 5 * 1024 * 1024; // 5 MB
    const ext = file.name.split(".").pop().toLowerCase();
    const isPdf = file.type === "application/pdf" || ext === "pdf";

    if (!isPdf) {
      if (els.adoptionFileInput) els.adoptionFileInput.value = "";
      showToast("Please upload a PDF document only.", "warn");
      return false;
    }
    if (file.size > MAX_SIZE) {
      if (els.adoptionFileInput) els.adoptionFileInput.value = "";
      showToast("Uploaded PDF file must be 5 MB or smaller.", "warn");
      return false;
    }
    return true;
  }

  async function uploadAdoptionDocument(file, refNumber) {
    if (typeof SUPABASE_URL !== "string" || !SUPABASE_URL.trim() ||
        typeof SUPABASE_ANON_KEY !== "string" || !SUPABASE_ANON_KEY.trim()) {
      console.warn("Supabase not configured — skipping document upload.");
      return null;
    }

    const safeRef = refNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = "doc_" + safeRef + "_" + Date.now() + ".pdf";
    const bucket = "adoption-documents";
    const storageUrl = SUPABASE_URL.replace(/\/+$/, "") +
      "/storage/v1/object/" + bucket + "/" + encodeURIComponent(filename);

    const res = await fetch(storageUrl, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_ANON_KEY.trim(),
        "Authorization": "Bearer " + SUPABASE_ANON_KEY.trim(),
        "Content-Type": "application/pdf",
        "x-upsert": "false"
      },
      body: file
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.warn("Storage upload failed for bucket " + bucket + ":", res.status, errText);
      return null;
    }

    return SUPABASE_URL.replace(/\/+$/, "") +
      "/storage/v1/object/public/" + bucket + "/" + encodeURIComponent(filename);
  }

  /* ======================================================================
     11 · DERIVED PANELS  (impact meters, stewardship list)
     Every figure below is computed from parks_data.json. Nothing is
     hand-authored, so these panels cannot drift from the register.
     ====================================================================== */

  function buildImpactPanels() {
    buildZoneMeter();
    buildConditionMeter();
    buildConstituencyMeter();
    buildFigureStack();
    if (window.Motion) {
      window.Motion.armMeters(document.getElementById("impact"));
    }
  }

  function buildZoneMeter() {
    if (!els.meterZones) return;

    const counts = { A: 0, B: 0, C: 0, D: 0 };
    const acres = { A: 0, B: 0, C: 0, D: 0 };
    for (const s of ALL_SITES) {
      if (counts[s.zone] === undefined) continue;
      counts[s.zone]++;
      if (typeof s.area_sqm === "number") acres[s.zone] += s.area_sqm / SQM_PER_ACRE;
    }

    const max = Math.max(...Object.values(counts)) || 1;
    const rows = ["A", "B", "C", "D"].map((z, i) => ({
      variant: ["a", "b", "c", "d"][i],
      name: "Zone " + z,
      value: counts[z].toLocaleString("en-IN") + " parks · " + acres[z].toFixed(0) + " ac",
      fill: counts[z] / max,
      index: i,
    }));

    els.meterZones.replaceChildren(buildMeterRows(rows));
  }

  function buildConditionMeter() {
    if (!els.meterCondition) return;

    const bands = [
      { key: "Good", name: "Good", variant: "a" },
      { key: "Better", name: "Better", variant: "c" },
      { key: "Average", name: "Average", variant: "b" },
      { key: "Bad", name: "Bad", variant: "d" },
      { key: "Not Recorded", name: "Not recorded", variant: "c" },
    ];

    const counts = Object.create(null);
    for (const s of ALL_SITES) {
      const k = s.condition || "Not Recorded";
      counts[k] = (counts[k] || 0) + 1;
    }

    const max = Math.max(...bands.map((b) => counts[b.key] || 0)) || 1;
    const total = ALL_SITES.length || 1;

    const rows = bands.map((b, i) => {
      const n = counts[b.key] || 0;
      return {
        variant: b.variant,
        name: b.name,
        value: n.toLocaleString("en-IN") + " parks · " + Math.round((n / total) * 100) + "%",
        fill: n / max,
        index: i,
      };
    });

    els.meterCondition.replaceChildren(buildMeterRows(rows));
  }

  function buildConstituencyMeter() {
    if (!els.meterConstituency) return;

    const counts = Object.create(null);
    for (const s of ALL_SITES) {
      if (!s.constituency) continue;
      counts[s.constituency] = (counts[s.constituency] || 0) + 1;
    }

    const sorted = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));
    const max = Math.max(...sorted.map((k) => counts[k])) || 1;
    const total = ALL_SITES.length || 1;
    const variants = ["a", "b", "c", "d"];

    const rows = sorted.map((name, i) => ({
      variant: variants[i % variants.length],
      name,
      value: counts[name].toLocaleString("en-IN") + " parks · " + Math.round((counts[name] / total) * 100) + "%",
      fill: counts[name] / max,
      index: i,
    }));

    els.meterConstituency.replaceChildren(buildMeterRows(rows));
  }

  function buildMeterRows(rows) {
    const frag = document.createDocumentFragment();
    for (const r of rows) {
      const row = document.createElement("div");
      row.className = "meter__row meter__row--" + r.variant;
      row.dataset.fill = r.fill.toFixed(4);
      row.style.setProperty("--i", String(r.index));

      const name = document.createElement("span");
      name.className = "meter__name";
      name.textContent = r.name;

      const val = document.createElement("span");
      val.className = "meter__val";
      val.textContent = r.value;

      /* The bar is decorative — the same information is already in the
         adjacent text — so it is hidden from assistive technology rather
         than given redundant ARIA meter semantics. */
      const track = document.createElement("div");
      track.className = "meter__track";
      track.setAttribute("aria-hidden", "true");
      const fill = document.createElement("div");
      fill.className = "meter__fill";
      track.appendChild(fill);

      row.append(name, val, track);
      frag.appendChild(row);
    }
    return frag;
  }

  function buildFigureStack() {
    if (!els.figureStack) return;

    let availableAcres = 0, availableCount = 0, largest = 0, totalAcres = 0, pmcCount = 0;
    const wards = new Set();
    const constituencies = new Set();

    for (const s of ALL_SITES) {
      const ac = typeof s.area_sqm === "number" ? s.area_sqm / SQM_PER_ACRE : 0;
      totalAcres += ac;
      if (s.ward) wards.add(s.ward);
      if (s.constituency) constituencies.add(s.constituency);
      if (ac > largest) largest = ac;
      if (s.status === "Available") {
        availableCount++;
        availableAcres += ac;
      } else if (s.status === "PMC Managed") {
        pmcCount++;
      }
    }

    const figures = [
      { value: availableAcres.toFixed(1), unit: "acres", label: "Green cover open for immediate adoption" },
      { value: String(pmcCount), unit: "parks", label: "Currently maintained by PMCs" },
      { value: largest.toFixed(1), unit: "acres", label: "Largest single park in the register" },
      { value: String(wards.size), unit: "wards", label: "Covered across " + constituencies.size + " constituencies" },
      { value: totalAcres.toFixed(1), unit: "acres", label: "Total municipal park area on record" },
    ];

    const frag = document.createDocumentFragment();
    for (const f of figures) {
      const fig = document.createElement("div");
      fig.className = "figure";

      const val = document.createElement("span");
      val.className = "figure__val num";
      val.textContent = f.value;
      const unit = document.createElement("span");
      unit.className = "unit";
      unit.textContent = f.unit;
      val.appendChild(unit);

      const label = document.createElement("span");
      label.className = "figure__label";
      label.textContent = f.label;

      fig.append(val, label);
      frag.appendChild(fig);
    }
    els.figureStack.replaceChildren(frag);
  }
  /* ======================================================================
     12 · TOAST
     ====================================================================== */

  let toastTimer = null;
  let toastExitTimer = null;

  function showToast(message, variant) {
    if (!els.toast) return;

    clearTimeout(toastTimer);
    clearTimeout(toastExitTimer);
    els.toast.className = "toast" + (variant === "warn" ? " toast--warn" : "");

    // Icon, then the message as text (never innerHTML — the message can
    // contain a park name straight from the dataset).
    els.toast.innerHTML =
      '<svg aria-hidden="true" focusable="false"><use href="#i-' +
      (variant === "warn" ? "info" : "check") + '"></use></svg>';
    const text = document.createElement("span");
    text.textContent = message;
    els.toast.appendChild(text);

    // Re-trigger enter animation smoothly when replacing an active toast.
    if (!els.toast.hidden) {
      els.toast.style.animation = "none";
      void els.toast.offsetWidth;
      els.toast.style.animation = "";
    }
    els.toast.hidden = false;

    toastTimer = setTimeout(() => {
      if (window.Motion && window.Motion.prefersReducedMotion) {
        els.toast.hidden = true;
        return;
      }
      els.toast.classList.add("is-leaving");
      toastExitTimer = setTimeout(() => {
        els.toast.hidden = true;
        els.toast.classList.remove("is-leaving");
      }, 220);
    }, 5000);
  }

  /* ======================================================================
     EVENT WIRING
     ====================================================================== */

  function bindEvents() {
    // ---- View switch (Cards, Split / Map, Full Map, Table) ----------
    if (els.viewCardsBtn) els.viewCardsBtn.addEventListener("click", () => switchView("cards"));
    if (els.viewSplitBtn) els.viewSplitBtn.addEventListener("click", () => switchView("split"));
    if (els.viewMapBtn) els.viewMapBtn.addEventListener("click", () => switchView("map"));
    if (els.viewTableBtn) els.viewTableBtn.addEventListener("click", () => switchView("table"));

    // ---- Search -----------------------------------------------------
    const debouncedFilter = debounce(applyFilters, 120);
    els.searchInput.addEventListener("input", () => {
      els.searchClear.hidden = !els.searchInput.value;
      debouncedFilter();
    });
    // Enter should not submit anything or reload; just apply immediately.
    els.searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); applyFilters(); }
    });
    els.searchClear.addEventListener("click", () => {
      els.searchInput.value = "";
      els.searchClear.hidden = true;
      applyFilters();
      els.searchInput.focus();
    });

    // ---- Status radiogroup ------------------------------------------
    els.statusTabs.addEventListener("click", (e) => {
      const tab = e.target.closest(".status-tab");
      if (!tab) return;
      selectedStatus = tab.dataset.status;
      setStatusChecked(selectedStatus);
      applyFilters();
    });
    els.statusTabs.addEventListener("keydown", onStatusKeydown);

    // ---- Focal Point Industrial Belt filter -------------------------
    if (els.focalPointSelect) {
      els.focalPointSelect.addEventListener("change", (e) => {
        setFocalPointFilter(e.target.value);
      });
    }
    if (els.focalPointChips) {
      els.focalPointChips.addEventListener("click", (e) => {
        const chip = e.target.closest(".fp-chip");
        if (!chip) return;
        const next = chip.dataset.fp === selectedFocalPoint ? "ALL" : chip.dataset.fp;
        setFocalPointFilter(next);
      });
    }

    // ---- Selects ----------------------------------------------------
    els.zoneSelect.addEventListener("change", (e) => { selectedZone = e.target.value; applyFilters(); });
    if (els.constituencySelect) {
      els.constituencySelect.addEventListener("change", (e) => { selectedConstituency = e.target.value; applyFilters(); });
    }
    els.wardSelect.addEventListener("change", (e) => {
      selectedWard = e.target.value;
      if (selectedWard !== "ALL" && selectedFocalPoint !== "ALL") {
        selectedFocalPoint = "ALL";
        syncFocalPointUI();
      }
      applyFilters();
    });
    if (els.conditionSelect) {
      els.conditionSelect.addEventListener("change", (e) => { selectedCondition = e.target.value; applyFilters(); });
    }
    els.sortSelect.addEventListener("change", () => applyFilters());

    // ---- Map layer chips (All / MCL / PMC Managed / Unattended / FOC / UC) --
    if (els.mapLayerBar) {
      els.mapLayerBar.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-map-layer]");
        if (!chip) return;
        selectedMapLayer = chip.dataset.mapLayer;
        syncMapLayerChipUI();
        renderViews();
        renderMapMarkers();
      });
    }

    // ---- Map color-by mode (Zone / Management / Condition) ----------
    [els.mapColorZoneBtn, els.mapColorMaintBtn, els.mapColorCondBtn].forEach((btn) => {
      if (!btn) return;
      btn.addEventListener("click", () => {
        mapColorMode = btn.dataset.mode;
        syncMapColorBtnUI();
        renderMapLegend();
        refreshMarkerIcons();
      });
    });

    // ---- Reset filters ----------------------------------------------
    els.resetFilters.addEventListener("click", resetAllFilters);

    // ---- Result delegation (cards + table action buttons) -----------
    els.siteList.addEventListener("click", (e) => {
      const card = e.target.closest(".site-card");
      if (card && card.dataset.id) openModal(card.dataset.id);
    });
    if (els.tableBody) {
      els.tableBody.addEventListener("click", (e) => {
        const btn = e.target.closest(".btn-table-action");
        if (btn && btn.dataset.id) openModal(btn.dataset.id);
      });
    }

    // ---- Internal pane scrolling (auto-loads batches without moving main page) -
    let autoLoading = false;
    function checkAutoLoad(el) {
      if (autoLoading || !el) return;
      const { scrollTop, scrollHeight, clientHeight } = el;
      if (scrollTop + clientHeight >= scrollHeight - 320) {
        if (renderLimit < FILTERED_SITES.length) {
          autoLoading = true;
          renderLimit += RENDER_CHUNK;
          renderViews();
          setTimeout(() => { autoLoading = false; }, 120);
        }
      }
    }

    if (els.resultsCardsPane) {
      els.resultsCardsPane.addEventListener("scroll", () => checkAutoLoad(els.resultsCardsPane), { passive: true });
    }
    if (els.tableContainer) {
      els.tableContainer.addEventListener("scroll", () => checkAutoLoad(els.tableContainer), { passive: true });
    }
    if (els.gisSplitList) {
      els.gisSplitList.addEventListener("scroll", () => checkAutoLoad(els.gisSplitList), { passive: true });
    }

    // ---- Mobile filter sheet ----------------------------------------
    if (els.filtersOpenBtn) els.filtersOpenBtn.addEventListener("click", openFilterSheet);
    if (els.filtersCloseBtn) els.filtersCloseBtn.addEventListener("click", closeFilterSheet);
    if (els.filtersScrim) els.filtersScrim.addEventListener("click", closeFilterSheet);
    if (els.filtersApplyBtn) els.filtersApplyBtn.addEventListener("click", closeFilterSheet);

    // ---- Modal ------------------------------------------------------
    els.modalClose.addEventListener("click", closeModal);
    els.modalOverlay.addEventListener("click", (e) => {
      if (e.target === els.modalOverlay) closeModal();
    });
    els.interestForm.addEventListener("submit", handleFormSubmit);

    // Receipt actions (copy ref, print receipt, close)
    if (els.receiptCopyBtn && els.receiptRef) {
      els.receiptCopyBtn.addEventListener("click", () => {
        const ref = els.receiptRef.textContent.trim();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(ref).then(() => {
            showToast("Reference copied: " + ref);
          }).catch(() => {
            showToast("Reference: " + ref);
          });
        } else {
          showToast("Reference: " + ref);
        }
      });
    }
    if (els.receiptPrintBtn) {
      els.receiptPrintBtn.addEventListener("click", () => {
        document.body.classList.add("is-printing-receipt");
        const cleanup = () => {
          document.body.classList.remove("is-printing-receipt");
          window.removeEventListener("afterprint", cleanup);
        };
        window.addEventListener("afterprint", cleanup);
        window.print();
      });
    }
    if (els.receiptCloseBtn) {
      els.receiptCloseBtn.addEventListener("click", closeModal);
    }

    // ---- Adoption document upload: click-to-browse + drag-and-drop ----
    if (els.adoptionFileInput) {
      els.adoptionFileInput.addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        if (file && validateAdoptionFile(file)) {
          showAdoptionFilePreview(file);
        }
      });
    }
    if (els.adoptionDropZone) {
      els.adoptionDropZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        els.adoptionDropZone.classList.add("is-dragover");
      });
      els.adoptionDropZone.addEventListener("dragleave", () => {
        els.adoptionDropZone.classList.remove("is-dragover");
      });
      els.adoptionDropZone.addEventListener("drop", (e) => {
        e.preventDefault();
        els.adoptionDropZone.classList.remove("is-dragover");
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file && validateAdoptionFile(file)) {
          showAdoptionFilePreview(file);
        }
      });
    }
    if (els.adoptionFileRemoveBtn) {
      els.adoptionFileRemoveBtn.addEventListener("click", clearAdoptionFile);
    }

    // Strict Indian mobile phone formatting & live input validation
    if (els.contactPhone) {
      els.contactPhone.addEventListener("input", () => {
        let val = els.contactPhone.value;
        // Strip common prefixes +91 or leading 0, spaces, dashes
        val = val.replace(/\s+/g, "").replace(/-/g, "");
        if (val.startsWith("+91")) val = val.slice(3);
        else if (val.startsWith("91") && val.length > 10) val = val.slice(2);
        else if (val.startsWith("0") && val.length > 10) val = val.slice(1);

        // Keep strictly digits, max 10
        val = val.replace(/\D/g, "").slice(0, 10);
        els.contactPhone.value = val;

        if (!val) {
          els.contactPhone.setCustomValidity("");
        } else if (!/^[6-9]/.test(val)) {
          els.contactPhone.setCustomValidity("Indian mobile numbers must start with 6, 7, 8, or 9.");
        } else if (val.length < 10) {
          els.contactPhone.setCustomValidity("Please enter all 10 digits (currently " + val.length + " of 10).");
        } else {
          els.contactPhone.setCustomValidity("");
        }
      });

      els.contactPhone.addEventListener("blur", () => {
        if (els.contactPhone.value && els.contactPhone.value.length < 10) {
          els.contactPhone.reportValidity();
        }
      });
    }

    // Modal locate button: zooms directly to site on GIS map
    if (els.modalLocateGis) {
      els.modalLocateGis.addEventListener("click", () => {
        const site = ALL_SITES.find((s) => s.id === selectedId);
        closeModal();
        if (site) focusSiteOnMap(site);
      });
    }

    if (els.tabStreetView) {
      els.tabStreetView.addEventListener("click", () => {
        if (currentModalSite && !siteHasStreetView(currentModalSite)) return;
        setImageryMode("street");
      });
    }
    if (els.tabSatellite) {
      els.tabSatellite.addEventListener("click", () => setImageryMode("satellite"));
    }

    // Global Escape: closes whichever layer is open (modal handles its own).
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isFilterSheetOpen()) closeFilterSheet();
    });

    // ---- Form CSR-1 entry points ------------------------------------
    // openInterestGlobal, openInterestFooter are now plain anchor → #registry;
    // openInterestFooter2 is a footer link — scroll it to registry too.
    const footerEoiLink = byId("openInterestFooter2");
    if (footerEoiLink) {
      footerEoiLink.addEventListener("click", (e) => {
        e.preventDefault();
        const registry = document.getElementById("registry");
        if (registry) registry.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }

    // ---- Theme hint banner dismiss ----------------------------------
    const themeHintDismiss = byId("themeHintDismiss");
    if (themeHintDismiss) {
      themeHintDismiss.addEventListener("click", () => {
        const banner = byId("themeHintBanner");
        if (banner) banner.hidden = true;
        pendingTheme = null;
      });
    }

    // ---- Fast-Track & custom theme selection -----------------------
    if (els.themeSelect) {
      els.themeSelect.addEventListener("change", toggleCustomThemeInput);
    }
    if (els.customThemeName) {
      els.customThemeName.addEventListener("input", () => {
        els.customThemeName.setCustomValidity("");
      });
    }

    document.querySelectorAll(".btn-theme-select, .theme-chip").forEach((btn) => {
      btn.addEventListener("click", () => openWithTheme(btn.dataset.theme));
    });

    // ---- Hash navigation (#gis) -------------------------------------
    function checkHash() {
      if (window.location.hash === "#gis") {
        switchView("split");
        const reg = document.getElementById("registry");
        if (reg) reg.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
    window.addEventListener("hashchange", checkHash);
    if (window.location.hash === "#gis") checkHash();
  }

  // Global helpers for Leaflet HTML popups
  window.__portalOpenModal = function (id) {
    openModal(id);
  };
  window.__portalOpenEoi = function (id) {
    openModal(id);
  };

  /* ---------------------------------------------------------------------- */

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }

  // Exposed only for the inline reset button rendered in the empty state
  // of older cached pages. Safe to remove after one deploy cycle.
  window.resetAllFilters = resetAllFilters;
})();

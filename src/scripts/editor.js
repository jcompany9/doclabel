import { track } from "./analytics.js";

// A4 시트 위 contenteditable 칸을 편집/스타일링하고 인쇄로 연결하는 엔진.
// 시트(#printSheet)나 편집 칸이 없는 페이지에서는 아무 일도 하지 않습니다.
const fields = [...document.querySelectorAll("[data-field]")];
const printSheet = document.getElementById("printSheet");

if (printSheet && fields.length) {
  const fieldToolbar = document.getElementById("fieldToolbar");
  const miniToolbar = document.getElementById("miniToolbar");

  // 같은 스타일 항목이 상단 리본과 미니 막대 두 곳에 있으므로 묶어서 다룹니다.
  const controls = (name) => [...document.querySelectorAll(`[data-style="${name}"]`)];
  const fontFamilyInputs = controls("fontFamily");
  const boldInputs = controls("bold");
  const fontSizeInputs = controls("fontSize");
  const letterSpacingInputs = controls("letterSpacing");
  const allStyleInputs = [...fontFamilyInputs, ...boldInputs, ...fontSizeInputs, ...letterSpacingInputs];
  const printButton = document.querySelector('[data-action="print"]');
  const templateTabs = [...document.querySelectorAll("[data-template-tab]")];

  // 세션 동안 한 번이라도 편집된 필드를 기록해 중복 이벤트를 막습니다.
  const editedFields = new Set();

  let activeField = null;
  let fieldStyles = {};

  function rememberValue(field) {
    field.dataset.lastValidValue = field.textContent;
  }

  function getDefaultStyleForField(field) {
    if (field.classList.contains("trade-cell")) {
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "14", letterSpacing: "0" };
    }
    if (field.classList.contains("trade-input")) {
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "15", letterSpacing: "0" };
    }
    if (field.closest && field.closest(".resign-sheet")) {
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "17", letterSpacing: "0" };
    }
    if (field.closest && field.closest(".template-labor .doc-table")) {
      // 근로계약서는 칸이 많고 촘촘해서 기본 글자를 작게
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "14", letterSpacing: "0" };
    }
    if (field.closest && field.closest(".resume-table")) {
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "15", letterSpacing: "0" };
    }
    // 법정서식(이전등록 신청서·자동차양도증명서)은 칸이 좁아 기본 글자를 작게
    if (field.classList.contains("gov-input") || field.classList.contains("gov-ruled-input")) {
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "13", letterSpacing: "0" };
    }
    if (field.classList.contains("title-input")) {
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "42", letterSpacing: "8" };
    }
    if (field.classList.contains("main-title-input")) {
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "700", fontSize: "42", letterSpacing: "8" };
    }
    if (field.classList.contains("year-chip-input") || field.classList.contains("project-input") || field.classList.contains("company-input")) {
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "22", letterSpacing: "0" };
    }
    if (field.classList.contains("split-year-input")) {
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "40", letterSpacing: "10" };
    }
    if (field.classList.contains("spine-detail-input")) {
      // 책등 칸은 폭이 14mm 남짓이라 18px 로는 "2026(하)" 조차 안 들어갑니다
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "14", letterSpacing: "0" };
    }
    if (field.classList.contains("spine-title-input")) {
      return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "34", letterSpacing: "4" };
    }
    return { fontFamily: "'Pretendard', sans-serif", fontWeight: "500", fontSize: "18", letterSpacing: "0" };
  }

  function getFieldKey(field) {
    return field.dataset.field;
  }

  function getFieldStyle(field) {
    return {
      ...getDefaultStyleForField(field),
      ...(fieldStyles[getFieldKey(field)] || {}),
    };
  }

  function applyStyleToField(field, style) {
    field.style.fontFamily = style.fontFamily;
    field.style.fontWeight = style.fontWeight;
    field.style.fontSize = `${style.fontSize}px`;
    field.style.letterSpacing = `${Number(style.letterSpacing) / 40}em`;
  }

  function applyAllFieldStyles() {
    fields.forEach((field) => {
      applyStyleToField(field, getFieldStyle(field));
    });
  }

  function fieldOverflows(field) {
    // 빈 칸은 안내문구(:empty::before)가 칸보다 넓어도 넘친 것이 아닙니다.
    // 이걸 넘침으로 보면 첫 렌더에서 커서가 그 칸으로 끌려갑니다.
    if (!field.textContent) {
      return false;
    }

    const tolerance = 1;
    return (
      field.scrollWidth > field.clientWidth + tolerance ||
      field.scrollHeight > field.clientHeight + tolerance
    );
  }

  function clampFieldValue(field) {
    if (!field) {
      return false;
    }

    // 줄바꿈이 실제로 있을 때만 textContent를 손댑니다. 매 입력마다 재할당하면
    // 커서가 맨 앞으로 튀어(글자 역순 입력) 한글 IME 조합도 깨지기 때문입니다.
    const cleaned = field.textContent.replace(/\n/g, "");
    if (cleaned !== field.textContent) {
      field.textContent = cleaned;
      placeCaretAtEnd(field);
    }

    // 문장 속 인라인 칸(예: 사직서 사유)은 폭으로 넘침을 잴 수 없어 글자 수로 제한
    const maxLength = Number(field.dataset.maxlength) || 0;
    const tooLong = maxLength > 0 && field.textContent.length > maxLength;

    if (!tooLong && !fieldOverflows(field)) {
      rememberValue(field);
      return false;
    }

    field.textContent = field.dataset.lastValidValue || "";
    placeCaretAtEnd(field);
    return true;
  }

  function updateTextControls() {
    const disabled = !activeField;
    // 리본은 늘 보이고, 선택된 칸이 없을 때는 컨트롤만 잠급니다.
    fieldToolbar.classList.toggle("is-idle", disabled);
    allStyleInputs.forEach((input) => {
      input.disabled = disabled;
    });

    if (miniToolbar) {
      miniToolbar.hidden = disabled;
    }

    if (disabled) {
      return;
    }

    const style = getFieldStyle(activeField);
    fontFamilyInputs.forEach((input) => {
      input.value = style.fontFamily;
    });
    boldInputs.forEach((input) => {
      input.checked = style.fontWeight === "700";
    });
    fontSizeInputs.forEach((input) => {
      input.value = style.fontSize;
    });
    letterSpacingInputs.forEach((input) => {
      input.value = style.letterSpacing;
    });
  }

  // 미니 막대를 선택한 칸 바로 위에 띄웁니다(화면 밖으로 나가지 않게 가둠).
  function positionFieldToolbar() {
    if (!miniToolbar || miniToolbar.hidden || !activeField) {
      return;
    }

    const field = activeField.getBoundingClientRect();
    const bar = miniToolbar.getBoundingClientRect();
    const gap = 8;
    // 상단 바 + 리본 아래로는 올라가지 않게
    const chrome = (document.querySelector(".ribbon")?.getBoundingClientRect().bottom ?? 0) + 6;

    let top = field.top - bar.height - gap;
    if (top < chrome) {
      top = Math.min(field.bottom + gap, window.innerHeight - bar.height - 8);
    }

    const left = Math.min(
      Math.max(8, field.left + field.width / 2 - bar.width / 2),
      window.innerWidth - bar.width - 8,
    );

    miniToolbar.style.top = `${Math.max(8, top)}px`;
    miniToolbar.style.left = `${left}px`;
  }

  function setActiveField(field) {
    activeField = field;
    fields.forEach((item) => item.classList.remove("active-field"));

    if (field) {
      field.classList.add("active-field");
    }

    updateTextControls();
    requestAnimationFrame(positionFieldToolbar);
  }

  function fillFields() {
    fields.forEach((field) => {
      field.textContent = "";
      rememberValue(field);
    });
  }

  function applyInitialState() {
    fillFields();
    fieldStyles = {};
    printSheet.dataset.template = printSheet.dataset.template || "single";
    templateTabs.forEach((tab) => {
      tab.setAttribute("aria-pressed", String(tab.dataset.templateTab === (printSheet.dataset.template || "single")));
    });
    applyAllFieldStyles();
    fields.forEach((field) => {
      clampFieldValue(field);
      rememberValue(field);
    });
    updateTextControls();
  }

  function placeCaretAtEnd(element) {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function handleInput(event) {
    const field = event.currentTarget;
    if (clampFieldValue(field)) {
      return;
    }
    const key = getFieldKey(field);
    if (!editedFields.has(key)) {
      editedFields.add(key);
      track("field_edit", { field: key, edited_fields_count: editedFields.size });
    }
  }

  function updateActiveFieldStyle(updater) {
    if (!activeField) {
      return;
    }

    const key = getFieldKey(activeField);
    const nextStyle = { ...getFieldStyle(activeField) };
    updater(nextStyle);
    fieldStyles[key] = nextStyle;
    applyStyleToField(activeField, nextStyle);
    clampFieldValue(activeField);
    updateTextControls();
  }

  function activeFieldKey() {
    return activeField ? getFieldKey(activeField) : "";
  }

  fields.forEach((field) => {
    rememberValue(field);
    field.addEventListener("beforeinput", (event) => {
      if (event.inputType === "insertParagraph") {
        event.preventDefault();
        return;
      }
      rememberValue(field);
    });
    field.addEventListener("input", handleInput);
    field.addEventListener("focus", () => setActiveField(field));
    field.addEventListener("click", () => setActiveField(field));
  });

  // 한쪽에서 바꾸면 값 적용 후 양쪽 컨트롤을 다시 맞춥니다.
  function syncGroup(inputs, source, prop) {
    inputs.forEach((input) => {
      if (input !== source) {
        input[prop] = source[prop];
      }
    });
  }

  fontFamilyInputs.forEach((select) => {
    select.addEventListener("change", () => {
      updateActiveFieldStyle((style) => {
        style.fontFamily = select.value;
      });
      syncGroup(fontFamilyInputs, select, "value");
      track("style_change", { style_type: "font_family", value: select.value, field: activeFieldKey() });
    });
  });

  boldInputs.forEach((toggle) => {
    toggle.addEventListener("change", () => {
      updateActiveFieldStyle((style) => {
        style.fontWeight = toggle.checked ? "700" : "500";
      });
      syncGroup(boldInputs, toggle, "checked");
      track("style_change", { style_type: "bold", value: toggle.checked ? "on" : "off", field: activeFieldKey() });
    });
  });

  fontSizeInputs.forEach((input) => {
    input.addEventListener("input", () => {
      updateActiveFieldStyle((style) => {
        style.fontSize = input.value;
      });
      syncGroup(fontSizeInputs, input, "value");
    });
    input.addEventListener("change", () => {
      track("style_change", { style_type: "font_size", value: input.value, field: activeFieldKey() });
    });
  });

  letterSpacingInputs.forEach((input) => {
    input.addEventListener("input", () => {
      updateActiveFieldStyle((style) => {
        style.letterSpacing = input.value;
      });
      syncGroup(letterSpacingInputs, input, "value");
    });
    input.addEventListener("change", () => {
      track("style_change", { style_type: "letter_spacing", value: input.value, field: activeFieldKey() });
    });
  });

  templateTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const template = tab.dataset.templateTab;
      printSheet.dataset.template = template;
      templateTabs.forEach((item) => {
        item.setAttribute("aria-pressed", String(item === tab));
      });
      setActiveField(null);
      track("template_switch", { template });
    });
  });

  // 인쇄 버튼은 인쇄 창만 엽니다. 실제 집계는 beforeprint 로 해서
  // 버튼 인쇄와 Ctrl+P(브라우저 인쇄)를 모두 한 번씩 정확히 기록합니다.
  if (printButton) {
    printButton.addEventListener("click", () => window.print());
  }
  window.addEventListener("beforeprint", () => {
    track("print", {
      template: printSheet.dataset.template || "single",
      edited_fields_count: editedFields.size,
    });
  });

  document.addEventListener("click", (event) => {
    const clickedField = event.target.closest("[data-field]");
    const clickedToolbar = event.target.closest("#fieldToolbar, #miniToolbar");

    if (!clickedField && !clickedToolbar) {
      setActiveField(null);
    }
  });

  window.addEventListener("resize", positionFieldToolbar);
  window.addEventListener("scroll", positionFieldToolbar, true);

  // ===== 날짜 선택(달력) → 칸에 형식화된 날짜 입력 (직접 타이핑도 그대로 가능) =====
  function formatPickedDate(value, format) {
    if (!value) return "";
    const [y, m, d] = value.split("-");
    if (format === "korean") return `${Number(y)}년 ${Number(m)}월 ${Number(d)}일`;
    return `${y}.${m}.${d}`; // dot 형식 (ISO 부분이 이미 0 채움)
  }

  function setFieldText(field, text) {
    field.textContent = text;
    clampFieldValue(field);
    const key = getFieldKey(field);
    if (!editedFields.has(key)) {
      editedFields.add(key);
      track("field_edit", { field: key, edited_fields_count: editedFields.size });
    }
  }

  const dateHiddenInputs = [...document.querySelectorAll(".date-input-hidden")];
  const fieldByKey = (key) => fields.find((f) => getFieldKey(f) === key);
  const findDateInput = (target, range) =>
    dateHiddenInputs.find((i) => i.dataset.target === target && (i.dataset.range || "") === (range || ""));

  document.querySelectorAll(".date-pick").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = findDateInput(btn.dataset.target, btn.dataset.range);
      if (!input) return;
      try {
        input.showPicker();
      } catch {
        input.focus();
        input.click();
      }
    });
  });

  dateHiddenInputs.forEach((input) => {
    input.addEventListener("change", () => {
      const field = fieldByKey(input.dataset.target);
      if (!field) return;

      if (input.dataset.range) {
        // 재직기간: 시작 ~ 종료 (종료 미선택 시 '현재')
        const startVal = findDateInput(input.dataset.target, "start")?.value;
        const endVal = findDateInput(input.dataset.target, "end")?.value;
        if (!startVal && !endVal) {
          setFieldText(field, "");
          return;
        }
        const startTxt = formatPickedDate(startVal, "dot");
        const endTxt = endVal ? formatPickedDate(endVal, "dot") : "현재";
        setFieldText(field, startTxt ? `${startTxt} ~ ${endTxt}` : `~ ${endTxt}`);
      } else {
        setFieldText(field, formatPickedDate(input.value, input.dataset.format));
      }
    });
  });

  // ===== 날짜 칸 직접 입력 시 자동 형식화 (칸을 벗어날 때) =====
  // "2026.6.29", "2026-6-29", "2026 6 29", "20260629" 등 어떻게 입력하든
  // 그 칸의 형식(년 월 일 / 점)에 맞춰 정리합니다.
  function dateMetaForField(key) {
    const inputs = dateHiddenInputs.filter((i) => i.dataset.target === key);
    if (!inputs.length) return null;
    const isRange = inputs.some((i) => i.dataset.range);
    return { isRange, format: isRange ? "dot" : inputs[0].dataset.format || "dot" };
  }

  function formatDatePieces(y, m, d, format) {
    if (!y) return "";
    if (format === "korean") {
      let s = `${Number(y)}년`;
      if (m) s += ` ${Number(m)}월`;
      if (d) s += ` ${Number(d)}일`;
      return s;
    }
    let s = y.padStart(4, "0");
    if (m) s += `.${m.padStart(2, "0")}`;
    if (d) s += `.${d.padStart(2, "0")}`;
    return s;
  }

  function normalizeOneDate(text, format) {
    const t = text.trim();
    if (!/\d/.test(t)) return t; // 숫자가 없으면(예: '현재') 그대로 둡니다.
    const groups = t.match(/\d+/g) || [];
    let y = "";
    let m = "";
    let d = "";
    if (groups.length === 1 && groups[0].length >= 5) {
      const g = groups[0]; // 구분자 없이 붙여 쓴 경우
      y = g.slice(0, 4);
      m = g.slice(4, 6);
      d = g.slice(6, 8);
    } else {
      y = (groups[0] || "").slice(0, 4);
      m = (groups[1] || "").slice(0, 2);
      d = (groups[2] || "").slice(0, 2);
    }
    return formatDatePieces(y, m, d, format);
  }

  function normalizeDateField(field) {
    const meta = dateMetaForField(getFieldKey(field));
    if (!meta) return;
    const text = field.textContent;
    let out;
    if (meta.isRange) {
      const idx = text.indexOf("~");
      const leftRaw = idx >= 0 ? text.slice(0, idx) : text;
      const rightRaw = idx >= 0 ? text.slice(idx + 1) : "";
      const left = normalizeOneDate(leftRaw, "dot");
      const right = /\d/.test(rightRaw) ? normalizeOneDate(rightRaw, "dot") : rightRaw.trim();
      out = right ? `${left} ~ ${right}` : left;
    } else {
      out = normalizeOneDate(text, meta.format);
    }
    if (out && out !== text) {
      setFieldText(field, out);
    }
  }

  fields.forEach((field) => {
    if (dateMetaForField(getFieldKey(field))) {
      field.addEventListener("blur", () => normalizeDateField(field));
    }
  });

  // ===== 직인(인감) 이미지 첨부 — 브라우저 안에서만 처리, 인쇄 시 함께 출력 =====
  document.querySelectorAll("[data-seal]").forEach((seal) => {
    const fileInput = seal.querySelector(".seal-file");
    const img = seal.querySelector(".seal-img");
    const removeBtn = seal.querySelector(".seal-remove");
    if (!fileInput || !img) return;

    seal.addEventListener("click", (event) => {
      if (event.target.closest(".seal-remove")) return;
      fileInput.click();
    });

    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        img.src = reader.result;
        seal.classList.add("has-seal");
        track("seal_attach", {});
      };
      reader.readAsDataURL(file);
    });

    if (removeBtn) {
      removeBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        img.removeAttribute("src");
        fileInput.value = "";
        seal.classList.remove("has-seal");
      });
    }
  });

  applyInitialState();
}


(() => {
  const cfg = window.APPBEE_CONFIG || {};
  const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
    !cfg.SUPABASE_URL.includes("PEGA_AQUI") &&
    !cfg.SUPABASE_ANON_KEY.includes("PEGA_AQUI");

  const $ = id => document.getElementById(id);

  let supabaseClient = null;
  let currentApiary = null;
  let currentUser = null;
  let hives = [];
  let mediaRecorder = null;
  let mediaStream = null;
  let audioChunks = [];
  let isRecording = false;
  let activeHiveId = null;
  const transcriptByHive = new Map();
  const formValuesByHive = new Map();

  // Datos estructurados de la revisión actual
  let currentLevels = {};
  let currentQuantities = {};

  const authView = $("auth-view");
  const appView = $("app-view");

 
const fieldNames = [
  "queen_seen",
  "queen_painted",
  "queen_paint_color",
  "queen_new",
  "queen_replaced",
  "queen_previous_paint_color",
  "queen_origin",
  "eggs",
  "brood",
  "eggs_age",
  "honey",
  "pollen",
  "varroa",
  "free_space",
  "feeding_done",
  "feed_type",
  "general_condition",
  "notes"
];

  function message(el, text, error = false) {
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("error", error);
  }

  // RELLENAR UN CAMPO DE LA REVISIÓN
  function setField(id, value) {
    const field = $(id);
    if (!field) return;
    field.value = value ?? "";
  }

  function showApp(user) {
    currentUser = user;
    authView.classList.add("hidden");
    appView.classList.remove("hidden");

    $("user-area").innerHTML =
      `${user.email} · <button id="logout-btn" class="text-button" style="color:#fff">Salir</button>`;

    $("logout-btn").addEventListener("click", async () => {
      await supabaseClient.auth.signOut();
      location.reload();
    });

    loadApiaries();
    checkAiConnection();
  }

  async function loadApiaries() {
    message($("app-message"), "Cargando tus colmenares…");

    const { data, error } = await supabaseClient
      .from("apiaries")
      .select("id,name,lat,lng")
      .order("created_at", { ascending: true });

    if (error) {
      message($("app-message"), "No se han podido cargar los colmenares: " + error.message, true);
      return;
    }

    const host = $("apiary-list");
    host.innerHTML = "";

    if (!data || !data.length) {
      host.innerHTML = '<div class="panel"><h3>Aún no hay colmenares</h3><p class="muted">Cuando tengas colmenares asociados a esta cuenta aparecerán aquí.</p></div>';
      message($("app-message"), "");
      return;
    }

    data.forEach(apiary => {
      const button = document.createElement("button");
      button.className = "apiary-card";
      button.innerHTML = '<div class="eyebrow">COLMENAR</div><h3></h3><p>Ver colmenas y empezar una revisión</p>';
      button.querySelector("h3").textContent = apiary.name;
      button.addEventListener("click", () => openApiary(apiary));
      host.appendChild(button);
    });

    message($("app-message"), "");
  }

  async function openApiary(apiary) {
    currentApiary = apiary;
    activeHiveId = null;
    $("transcript").value = "";
    fieldNames.forEach(id => setField(id, ""));
    currentLevels = {};
    currentQuantities = {};
    $("apiary-title").textContent = apiary.name;
    $("apiary-detail").classList.remove("hidden");
    $("apiary-list").classList.add("hidden");

    const { data, error } = await supabaseClient
      .from("hives")
      .select("id,name,pos")
      .eq("apiary_id", apiary.id)
      .order("pos");

    if (error) {
      message($("app-message"), "Error cargando colmenas: " + error.message, true);
      return;
    }

    hives = data || [];
    renderHives();
  }

  function renderHives() {
    const select = $("hive-select");
    const list = $("hive-list");

    select.innerHTML = '<option value="">Aún no seleccionada</option>';
    list.innerHTML = "";

    hives.forEach(hive => {
      const option = document.createElement("option");
      option.value = hive.id;
      option.textContent = hive.name;
      select.appendChild(option);

      const button = document.createElement("button");
      button.className = "hive-chip";
      button.textContent = hive.name;
      button.addEventListener("click", () => selectHive(hive.id));
      list.appendChild(button);
    });
  }

  function selectHive(id) {
    const previousHiveId = activeHiveId;
    if (previousHiveId) {
      transcriptByHive.set(previousHiveId, $("transcript").value);
      formValuesByHive.set(previousHiveId, {
        values: Object.fromEntries(fieldNames.map(field => [field, $(field)?.value ?? ""])),
        levels: currentLevels,
        quantities: currentQuantities
      });
    }
    activeHiveId = id || null;
    $("hive-select").value = id;
    $("transcript").value = id ? (transcriptByHive.get(id) || "") : "";
    $("transcript").dataset.final = $("transcript").value;
    const saved = id ? formValuesByHive.get(id) : null;
    fieldNames.forEach(field => setField(field, saved?.values?.[field] || ""));
    currentLevels = saved?.levels || {};
    currentQuantities = saved?.quantities || {};

    document.querySelectorAll(".hive-chip").forEach((el, index) => {
      el.classList.toggle("selected", hives[index]?.id === id);
    });

    if (id) {
      loadInspectionHistory(id);
    } else {
      $("inspection-history").textContent = "Selecciona una colmena para consultar sus revisiones.";
    }
  }

  $("back-btn").addEventListener("click", () => {
    $("apiary-detail").classList.add("hidden");
    $("apiary-list").classList.remove("hidden");
    currentApiary = null;
  });

  $("refresh-btn").addEventListener("click", loadApiaries);
  $("hive-select").addEventListener("change", () => selectHive($("hive-select").value));

  // ASISTENTE DE VOZ CON GROQ (a través de Supabase Edge Function)
  function voiceMessage(text, error = false) {
    if ($("record-status")) {
      $("record-status").textContent = text;
      $("record-status").classList.toggle("error", error);
    }
  }

  function supportedAudioMimeType() {
    if (!window.MediaRecorder) return "";
    const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
    return candidates.find(type => MediaRecorder.isTypeSupported(type)) || "";
  }

  async function checkAiConnection() {
    const status = $("ai-status");
    if (!status || !supabaseClient) return;
    status.textContent = "Comprobando conexión con Groq…";
    status.classList.remove("error");
    try {
      const { data, error } = await supabaseClient.functions.invoke("appbee-ai--", { body: { action: "health" } });
      if (error) throw error;
      if (!data?.success || !data?.chat_model_available || !data?.transcription_model_available) {
        throw new Error(data?.error || "La función está desplegada, pero no se han validado todos los modelos.");
      }
      status.textContent = "IA conectada · transcripción e interpretación disponibles.";
    } catch (error) {
      console.error("Comprobación de IA:", error);
      status.textContent = "IA sin conexión: " + (error.message || "comprueba el despliegue de appbee-ai-- y el secreto GROQ_API_KEY.");
      status.classList.add("error");
    }
  }

  function setupVoice() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      $("record-btn").disabled = true;
      voiceMessage("Este navegador no permite grabar audio. Abre AppBee en Chrome o Edge actualizado y utiliza HTTPS.", true);
      return;
    }
    voiceMessage("IA preparada. Selecciona una colmena y pulsa para grabar.");
  }

  function normalizeHiveSpeech(text) {
    return String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  function spokenNumber(word) {
    const nums = { cero:0, un:1, uno:1, una:1, dos:2, tres:3, cuatro:4, cinco:5, seis:6, siete:7, ocho:8, nueve:9, diez:10, once:11, doce:12, trece:13, catorce:14, quince:15, dieciseis:16, diecisiete:17, dieciocho:18, diecinueve:19, veinte:20, veintiuno:21, veintidos:22, veintitres:23, veinticuatro:24, veinticinco:25, veintiseis:26, veintisiete:27, veintiocho:28, veintinueve:29, treinta:30 };
    if (/^\d+$/.test(word || "")) return Number(word);
    return nums[word] ?? null;
  }

  function detectHive(text) {
    const clean = normalizeHiveSpeech(text).replace(/[.,;!?]/g, " ");
    const match = clean.match(/\bcolmenas?\s+(?:numero\s+)?(\d+|cero|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieciseis|diecisiete|dieciocho|diecinueve|veinte|veintiuno|veintidos|veintitres|veinticuatro|veinticinco|veintiseis|veintisiete|veintiocho|veintinueve|treinta)\b/);
    if (!match) return;
    const number = spokenNumber(match[1]);
    if (number === null) return;
    const found = hives.find(hive => {
      const digits = String(hive.name).match(/\d+/);
      return digits && Number(digits[0]) === number;
    });
    if (!found) {
      voiceMessage(`Has mencionado la colmena ${number}, pero no aparece en este colmenar.`, true);
      return;
    }
    if ($("hive-select").value === found.id) return;
    if (window.confirm(`La grabación menciona ${found.name}. ¿Quieres cambiar a esa colmena?`)) {
      selectHive(found.id);
      voiceMessage(`Colmena seleccionada: ${found.name}. Comprueba que la transcripción corresponde a ella.`);
    } else {
      voiceMessage("He mantenido la colmena seleccionada. Revisa la transcripción antes de interpretarla.", true);
    }
  }

  async function startVoice() {
    if (!currentApiary) return voiceMessage("Primero abre un colmenar.", true);
    if (!supabaseClient) return voiceMessage("No hay conexión con Supabase.", true);
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const mimeType = supportedAudioMimeType();
      mediaRecorder = mimeType ? new MediaRecorder(mediaStream, { mimeType }) : new MediaRecorder(mediaStream);
      audioChunks = [];
      mediaRecorder.ondataavailable = event => { if (event.data?.size) audioChunks.push(event.data); };
      mediaRecorder.onerror = event => {
        console.error("MediaRecorder:", event.error);
        voiceMessage("Ha ocurrido un error al grabar el audio.", true);
        finishRecordingUI();
      };
      mediaRecorder.onstop = async () => {
        const type = mediaRecorder?.mimeType || "audio/webm";
        const blob = new Blob(audioChunks, { type });
        audioChunks = [];
        if (mediaStream) mediaStream.getTracks().forEach(track => track.stop());
        mediaStream = null;
        finishRecordingUI();
        if (blob.size < 1000) return voiceMessage("La grabación es demasiado corta o está vacía. Inténtalo de nuevo.", true);
        await transcribeAudio(blob);
      };
      mediaRecorder.start();
      isRecording = true;
      $("record-btn").classList.add("recording");
      $("record-btn").innerHTML = "<span>■</span><strong>Detener grabación</strong>";
      voiceMessage("Grabando… habla con normalidad. Pulsa de nuevo para enviar el audio a la IA.");
    } catch (error) {
      console.error(error);
      const msg = error?.name === "NotAllowedError" ? "No has dado permiso para utilizar el micrófono. Actívalo en los permisos del navegador." : "No se ha podido abrir el micrófono. Comprueba que estás en HTTPS y que no lo está usando otra aplicación.";
      voiceMessage(msg, true);
      finishRecordingUI();
    }
  }

  function finishRecordingUI() {
    isRecording = false;
    $("record-btn").classList.remove("recording");
    $("record-btn").innerHTML = "<span>🎙</span><strong>Empezar a hablar</strong>";
  }

  function stopVoice() {
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      voiceMessage("Procesando grabación… no cierres esta página.");
      mediaRecorder.stop();
    }
  }

  async function transcribeAudio(blob) {
    const button = $("record-btn");
    button.disabled = true;
    voiceMessage("Enviando audio a Groq para transcribirlo…");
    try {
      const form = new FormData();
      const extension = blob.type.includes("mp4") ? "m4a" : "webm";
      form.append("action", "transcribe");
      form.append("audio", blob, `appbee-${Date.now()}.${extension}`);
      const { data, error } = await supabaseClient.functions.invoke("appbee-ai--", { body: form });
      if (error) throw error;
      if (!data?.success || !data?.transcription) throw new Error(data?.error || "La IA no ha devuelto ninguna transcripción.");
      // Detecta y confirma el cambio de colmena antes de añadir este audio,
      // para no mezclar por accidente notas de dos colmenas distintas.
      detectHive(data.transcription);
      const next = [$("transcript").value.trim(), data.transcription.trim()].filter(Boolean).join("\n\n");
      $("transcript").value = next;
      if (activeHiveId) transcriptByHive.set(activeHiveId, next);
      voiceMessage("Transcripción completada por Groq. Puedes añadir otra grabación o pedir a la IA que interprete la revisión.");
    } catch (error) {
      console.error("Error de transcripción:", error);
      voiceMessage("No se ha podido transcribir: " + (error.message || "error desconocido"), true);
    } finally {
      button.disabled = false;
    }
  }

  $("record-btn").addEventListener("click", () => {
    if (isRecording) stopVoice();
    else startVoice();
  });


  // INTERPRETACIÓN APÍCOLA: NIVELES Y CANTIDADES

  function normalizeText(text) {
    return String(text || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[¿?¡!]/g, "")
      .trim();
  }

  function numberFromText(value) {
    const numbers = {
      cero: 0, un: 1, uno: 1, una: 1,
      dos: 2, tres: 3, cuatro: 4, cinco: 5,
      seis: 6, siete: 7, ocho: 8, nueve: 9,
      diez: 10, once: 11, doce: 12, trece: 13,
      catorce: 14, quince: 15, dieciseis: 16,
      diecisiete: 17, dieciocho: 18, diecinueve: 19,
      veinte: 20, veintiuno: 21, veintidos: 22,
      veintitres: 23, veinticuatro: 24,
      veinticinco: 25, veintiseis: 26,
      veintisiete: 27, veintiocho: 28,
      veintinueve: 29, treinta: 30
    };

    const clean = normalizeText(value);

    if (/^\d+(?:[.,]\d+)?$/.test(clean)) {
      return Number(clean.replace(",", "."));
    }

    return numbers[clean] ?? null;
  }

  function extractQuantity(text) {
    const normalized = normalizeText(text);

    const numberWords =
      "cero|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieciseis|diecisiete|dieciocho|diecinueve|veinte|veintiuno|veintidos|veintitres|veinticuatro|veinticinco|veintiseis|veintisiete|veintiocho|veintinueve|treinta";

    const expression = new RegExp(
      "\\b(\\d+(?:[.,]\\d+)?|" + numberWords + ")\\s+" +
      "(cuadros?|panales?|alzas?|abejas?|acaros?|varroas?|gramos?|kilos?|kilogramos?|litros?|dias?|semanas?|meses?|celdillas?|colmenas?)\\b"
    );

    const match = normalized.match(expression);

    if (!match) return null;

    const value = numberFromText(match[1]);

    if (value === null) return null;

    let unit = match[2];

    const aliases = {
      cuadro: "cuadros",
      cuadros: "cuadros",
      panal: "panales",
      panales: "panales",
      alza: "alzas",
      alzas: "alzas",
      abeja: "abejas",
      abejas: "abejas",
      acaro: "ácaros",
      acaros: "ácaros",
      varroa: "varroas",
      varroas: "varroas",
      gramo: "gramos",
      gramos: "gramos",
      kilo: "kilos",
      kilos: "kilos",
      kilogramo: "kilos",
      kilogramos: "kilos",
      litro: "litros",
      litros: "litros",
      dia: "días",
      dias: "días",
      semana: "semanas",
      semanas: "semanas",
      mes: "meses",
      meses: "meses",
      celdilla: "celdillas",
      celdillas: "celdillas",
      colmena: "colmenas",
      colmenas: "colmenas"
    };

    unit = aliases[unit] || unit;

    const period = /\b(al dia|por dia|diarios|diarias|cada dia)\b/.test(normalized)
      ? "día"
      : null;

    return {
      value,
      unit,
      period
    };
  }

  function getLevel(text, type) {
    const t = normalizeText(text);

    const rules = {
      varroa: [
        [/\b(sin varroa|no hay varroa|libre de varroa|ausencia de varroa)\b/, "ausente"],
        [/\b(muy baja|apenas|casi nada|minima)\b/, "muy baja"],
        [/\b(muy alta|altisima|gravemente afectada|muchisima varroa)\b/, "muy alta"],
        [/\b(alta|mucha varroa|muy afectada|bastante afectada)\b/, "alta"],
        [/\b(media|moderada|cantidad moderada)\b/, "media"],
        [/\b(baja|poca varroa|algo de varroa|poca presencia)\b/, "baja"]
      ],
      honey: [
        [/\b(sin miel|sin reservas|nada de miel)\b/, "sin reservas"],
        [/\b(muy abundante|muchisima miel)\b/, "muy abundante"],
        [/\b(abundante|mucha miel|bastante miel|bien de miel|reservas altas)\b/, "abundante"],
        [/\b(media|moderada|reservas normales|cantidad normal)\b/, "media"],
        [/\b(poca miel|escasa|escasez|reservas bajas)\b/, "escasa"]
      ],
      pollen: [
        [/\b(sin polen|nada de polen)\b/, "sin reservas"],
        [/\b(muy abundante|muchisimo polen)\b/, "muy abundante"],
        [/\b(abundante|mucho polen|bastante polen)\b/, "abundante"],
        [/\b(media|moderado|cantidad normal)\b/, "media"],
        [/\b(poco polen|escaso|escasez)\b/, "escaso"]
      ],
      brood: [
        [/\b(sin cria|no hay cria|ausencia de cria)\b/, "ausente"],
        [/\b(muy abundante|muchisima cria)\b/, "muy abundante"],
        [/\b(abundante|mucha cria|bastante cria|cria compacta)\b/, "abundante"],
        [/\b(media|moderada|cria normal)\b/, "media"],
        [/\b(escasa|poca cria|cria salteada|cria irregular)\b/, "escasa"]
      ],
      population: [
        [/\b(muy debil|despoblada|casi sin abejas)\b/, "muy débil"],
        [/\b(muy fuerte|fortisima|muchisimas abejas)\b/, "muy fuerte"],
        [/\b(fuerte|muy poblada|mucha abeja|muchas abejas|bien poblada)\b/, "fuerte"],
        [/\b(media|normal|poblacion normal)\b/, "media"],
        [/\b(debil|poco poblada|pocas abejas)\b/, "débil"]
      ],
      free_space: [
        [/\b(sin espacio|ningun espacio|no tiene espacio|bloqueada|saturada|llena de abejas)\b/, "ninguno"],
        [/\b(poco espacio|falta espacio|falta de espacio|necesita espacio|necesita cuadros)\b/, "poco"],
        [/\b(espacio suficiente|espacio correcto|espacio adecuado)\b/, "suficiente"],
        [/\b(mucho espacio|bastante espacio|espacio de sobra)\b/, "mucho"]
      ]
    };

    const selectedRules = rules[type] || [];

    for (const [expression, level] of selectedRules) {
      if (expression.test(t)) return level;
    }

    return null;
  }

  async function interpretTranscript() {
    const originalText = $("transcript").value.trim();
    const hiveId = $("hive-select").value;
    if (!originalText) return message($("interpret-message"), "Primero graba o escribe una revisión.", true);
    if (!hiveId) return message($("interpret-message"), "Selecciona la colmena a la que corresponde esta revisión.", true);
    const button = $("interpret-btn");
    button.disabled = true;
    message($("interpret-message"), "La IA está analizando la revisión…");
    try {
      const selectedHive = hives.find(hive => hive.id === hiveId);
      const { data, error } = await supabaseClient.functions.invoke("appbee-ai--", {
        body: {
          action: "interpret",
          transcript: originalText,
          hive_name: selectedHive?.name || "",
          current_values: Object.fromEntries(fieldNames.map(id => [id, $(id)?.value ?? ""]))
        }
      });
      if (error) throw error;
      if (!data?.success || !data?.inspection) throw new Error(data?.error || "La IA no ha devuelto datos estructurados.");
      const result = data.inspection;
      const allowed = new Set(fieldNames);
      let changed = 0;
      for (const [key, value] of Object.entries(result)) {
        if (!allowed.has(key) || value === null || value === undefined || value === "") continue;
        if (
  key === "queen_seen" ||
  key === "queen_painted" ||
  key === "queen_new" ||
  key === "queen_replaced" ||
  key === "feeding_done"
) {
          if (typeof value === "boolean") setField(key, String(value));
          else if (value === "true" || value === "false") setField(key, value);
          else continue;
        } else setField(key, String(value));
        changed++;
      }
      currentLevels = result.levels && typeof result.levels === "object" ? result.levels : {};
      currentQuantities = result.quantities && typeof result.quantities === "object" ? result.quantities : {};
      message($("interpret-message"), `Interpretación completada. La IA ha rellenado ${changed} apartados. Revisa cada dato: no se guardará nada hasta que pulses «Guardar revisión».`);
    } catch (error) {
      console.error("Error interpretando con IA:", error);
      message($("interpret-message"), "No se ha podido interpretar con la IA: " + (error.message || "error desconocido"), true);
    } finally {
      button.disabled = false;
    }
  }


  // CONECTAR EL BOTÓN UNA SOLA VEZ
  $("interpret-btn").addEventListener("click", interpretTranscript);
// CARGAR HISTORIAL DE REVISIONES

async function loadInspectionHistory(hiveId) {

  const history = $("inspection-history");

  if (!history) return;

  if (!hiveId) {
    history.textContent =
      "Selecciona una colmena para consultar sus revisiones.";
    return;
  }

  history.textContent = "Cargando revisiones...";

  const { data, error } = await supabaseClient
    .from("inspections")
    .select("*")
    .eq("hive_id", hiveId)
    .eq("user_id", currentUser.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error cargando historial:", error);
    history.textContent =
      "No se ha podido cargar el historial: " + error.message;
    return;
  }

  history.replaceChildren();

  if (!data || data.length === 0) {
    history.textContent =
      "Todavía no hay revisiones guardadas para esta colmena.";
    return;
  }

  data.forEach(inspection => {

    const item = document.createElement("div");
    item.className = "history-item";

    const date = document.createElement("strong");
    date.textContent = new Date(
      inspection.created_at
    ).toLocaleString("es-ES");

    const details = document.createElement("p");

    details.textContent = [
      inspection.general_condition,
      inspection.notes
    ].filter(Boolean).join(" · ") ||
      "Revisión sin observaciones generales.";

    item.appendChild(date);
    item.appendChild(details);
    history.appendChild(item);

  });
}
  // GUARDAR REVISIÓN EN SUPABASE

function getInspectionData() {
    const booleanValue = id => {
      const value = $(id).value;
      return value === "" ? null : value === "true";
    };

    const textValue = id => {
      return $(id).value.trim() || null;
    };

    return {
      user_id: currentUser.id,
      hive_id: $("hive-select").value,

      queen_seen: booleanValue("queen_seen"),
      queen_painted: booleanValue("queen_painted"),
      queen_paint_color: textValue("queen_paint_color"),
      queen_new: booleanValue("queen_new"),
      queen_replaced: booleanValue("queen_replaced"),
      queen_previous_paint_color: textValue("queen_previous_paint_color"),
      queen_origin: textValue("queen_origin"),

      eggs: textValue("eggs"),
      brood: textValue("brood"),
      eggs_age: textValue("eggs_age"),
      honey: textValue("honey"),
      pollen: textValue("pollen"),
      varroa: textValue("varroa"),
      free_space: textValue("free_space"),

      feeding_done: booleanValue("feeding_done"),
      feed_type: textValue("feed_type"),
      general_condition: textValue("general_condition"),
      notes: textValue("notes"),

      custom_values: {
        levels: currentLevels || {},
        quantities: currentQuantities || {},
        transcript: $("transcript").value.trim() || null,
        source: "groq-ai"
      }
    };
  }
  
  // GUARDAR REVISIÓN EN SUPABASE
  async function saveInspection() {
    const button = $("save-inspection-btn");
    const status = $("save-message");

    try {
      if (!supabaseClient) {
        throw new Error("No hay conexión con Supabase.");
      }

      if (!currentUser) {
        throw new Error("No hay una sesión iniciada.");
      }

      const hiveId = $("hive-select")?.value;

      if (!hiveId) {
        throw new Error("Selecciona primero una colmena.");
      }

      if (button) button.disabled = true;

      message(status, "Guardando revisión…");

      const inspectionData = getInspectionData();

      // Comprobar que se envían los datos de la colmena correcta
      if (!inspectionData.hive_id) {
        throw new Error("No se ha identificado la colmena.");
      }

      const { data, error } = await supabaseClient
        .from("inspections")
        .insert([inspectionData])
        .select();

      if (error) {
        console.error("Error de Supabase:", error);
        throw new Error(error.message);
      }

      if (!data || data.length === 0) {
        throw new Error("Supabase no ha confirmado la creación de la revisión.");
      }

      message(
        status,
        "¡Revisión guardada correctamente! 🐝"
      );

      console.log("Revisión guardada:", data[0]);

      // Actualizar historial
      await loadInspectionHistory(hiveId);

      // Conservar los datos de la revisión en la sesión
      transcriptByHive.set(hiveId, $("transcript").value);
      formValuesByHive.set(hiveId, {
        values: Object.fromEntries(
          fieldNames.map(field => [field, $(field)?.value ?? ""])
        ),
        levels: { ...currentLevels },
        quantities: { ...currentQuantities }
      });

    } catch (error) {
      console.error("Error al guardar revisión:", error);

      message(
        status,
        "No se ha podido guardar la revisión: " + error.message,
        true
      );

    } finally {
      if (button) button.disabled = false;
    }
  }

  // Conectar el botón de guardar
  $("save-inspection-btn")?.addEventListener(
    "click",
    saveInspection
  );

  // INICIO DE SESIÓN Y REGISTRO

  $("auth-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!supabaseClient) return;

    const { error } = await supabaseClient.auth.signInWithPassword({
      email: $("email").value,
      password: $("password").value
    });

    if (error) {
      message($("auth-message"), error.message, true);
    }
  });

  $("signup-btn").addEventListener("click", async () => {
    if (!supabaseClient) return;

    const { error } = await supabaseClient.auth.signUp({
      email: $("email").value,
      password: $("password").value
    });

    if (error) {
      message($("auth-message"), error.message, true);
    } else {
      message(
        $("auth-message"),
        "Solicitud enviada. Si la verificación por correo está activada, revisa tu bandeja de entrada."
      );
    }
  });

  // CONFIGURACIÓN E INICIO DE SUPABASE

  if (!configured || !window.supabase) {
    message(
      $("auth-message"),
      "Falta configurar Supabase. Abre config.js y añade la URL del proyecto y la clave pública anon/publishable.",
      true
    );

    $("login-btn").disabled = true;
    $("signup-btn").disabled = true;

  } else {
    supabaseClient = window.supabase.createClient(
      cfg.SUPABASE_URL,
      cfg.SUPABASE_ANON_KEY
    );

    supabaseClient.auth.getSession().then(({ data, error }) => {
      if (error) {
        message($("auth-message"), error.message, true);
        return;
      }

      if (data.session) {
        showApp(data.session.user);
      }
    });

    supabaseClient.auth.onAuthStateChange((event, session) => {
      if (session && event !== "INITIAL_SESSION") {
        showApp(session.user);
      }
    });
  }

  setupVoice();

})();

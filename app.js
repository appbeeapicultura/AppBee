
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
  let recognition = null;
  let isRecording = false;

  // Datos estructurados de la revisión actual
  let currentLevels = {};
  let currentQuantities = {};

  const authView = $("auth-view");
  const appView = $("app-view");

  const fieldNames = [
    "queen_seen", "eggs", "brood", "eggs_age", "honey",
    "pollen", "varroa", "free_space", "feeding_done",
    "feed_type", "general_condition", "notes"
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
    $("hive-select").value = id;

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

  // RECONOCIMIENTO DE VOZ

  function voiceMessage(text, error = false) {
    message($("voice-support"), text, error);
    if ($("record-status")) {
      $("record-status").textContent = text;
    }
  }

  function setupVoice() {
    const SpeechRecognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      $("record-btn").disabled = true;
      voiceMessage(
        "Tu navegador no admite reconocimiento de voz. Utiliza Google Chrome.",
        true
      );
      return;
    }

    recognition = new SpeechRecognition();

    recognition.lang = "es-ES";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      isRecording = true;
      $("record-btn").classList.add("recording");
      $("record-btn").innerHTML =
        "<span>■</span><strong>Detener grabación</strong>";

      voiceMessage("🎙 Escuchando... Habla ahora.");
    };

    recognition.onresult = event => {
      let finalText = "";
      let interim = "";

      for (let i = 0; i < event.results.length; i++) {
        const part = event.results[i][0].transcript;

        if (event.results[i].isFinal) {
          finalText += part + " ";
        } else {
          interim += part;
        }
      }

      const area = $("transcript");

      area.dataset.final = finalText.trim();
      area.value = finalText + interim;

      detectHive(area.value);
    };

    recognition.onerror = event => {
      console.error("Error de reconocimiento:", event.error);

      if (event.error === "no-speech") {
        voiceMessage(
          "No he detectado voz. Comprueba que estás hablando cerca del micrófono.",
          true
        );
      } else if (event.error === "not-allowed" ||
                 event.error === "service-not-allowed") {
        voiceMessage(
          "No tienes permiso para utilizar el micrófono. Actívalo en los permisos de Chrome.",
          true
        );
      } else if (event.error === "audio-capture") {
        voiceMessage(
          "No se encuentra ningún micrófono disponible.",
          true
        );
      } else if (event.error !== "aborted") {
        voiceMessage(
          "Error al grabar: " + event.error,
          true
        );
      }

      stopVoice();
    };

    recognition.onend = () => {
      if (isRecording) {
        try {
          recognition.start();
        } catch (error) {
          console.warn("No se pudo reanudar el reconocimiento:", error);
        }
      } else {
        $("record-btn").classList.remove("recording");
      }
    };

    voiceMessage(
      "Reconocimiento de voz preparado. Puedes empezar a grabar."
    );
  }

  // CONVERTIR NÚMEROS ESCRITOS EN PALABRAS A CIFRAS

  function normalizeHiveNumber(value) {
    const numbers = {
      "cero": 0,
      "uno": 1,
      "una": 1,
      "un": 1,
      "dos": 2,
      "tres": 3,
      "cuatro": 4,
      "cinco": 5,
      "seis": 6,
      "siete": 7,
      "ocho": 8,
      "nueve": 9,
      "diez": 10,
      "once": 11,
      "doce": 12,
      "trece": 13,
      "catorce": 14,
      "quince": 15,
      "dieciséis": 16,
      "diecisiete": 17,
      "dieciocho": 18,
      "diecinueve": 19,
      "veinte": 20,
      "veintiuno": 21,
      "veintidós": 22,
      "veintitrés": 23,
      "veinticuatro": 24,
      "veinticinco": 25,
      "veintiséis": 26,
      "veintisiete": 27,
      "veintiocho": 28,
      "veintinueve": 29,
      "treinta": 30
    };

    const normalized = value.toLowerCase().trim();

    if (/^\d+$/.test(normalized)) {
      return String(parseInt(normalized, 10));
    }

    return numbers[normalized] !== undefined
      ? String(numbers[normalized])
      : null;
  }

  // DETECTAR NÚMERO DE COLMENA POR VOZ
  // Solo cambia de colmena si se menciona expresamente "colmena".

  function detectHive(text) {
    if (!text || !hives.length) return;

    const numberWords = {
      cero: 0,
      uno: 1,
      una: 1,
      un: 1,
      dos: 2,
      tres: 3,
      cuatro: 4,
      cinco: 5,
      seis: 6,
      siete: 7,
      ocho: 8,
      nueve: 9,
      diez: 10,
      once: 11,
      doce: 12,
      trece: 13,
      catorce: 14,
      quince: 15,
      dieciseis: 16,
      diecisiete: 17,
      dieciocho: 18,
      diecinueve: 19,
      veinte: 20,
      veintiuno: 21,
      veintidos: 22,
      veintitres: 23,
      veinticuatro: 24,
      veinticinco: 25,
      veintiseis: 26,
      veintisiete: 27,
      veintiocho: 28,
      veintinueve: 29,
      treinta: 30
    };

    const cleanText = text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[.,;!?]/g, " ");

    const words = cleanText.split(/\s+/);
    let spoken = null;

    for (let i = 0; i < words.length; i++) {
      if (words[i] === "colmena" || words[i] === "colmenas") {
        let next = words[i + 1];

        if (next === "numero") {
          next = words[i + 2];
        }

        if (next && /^\d+$/.test(next)) {
          spoken = parseInt(next, 10);
          break;
        }

        if (next && numberWords[next] !== undefined) {
          spoken = numberWords[next];
          break;
        }
      }
    }

    // No se buscan números sueltos para evitar confundirlos
    // con cantidades de cuadros, kilos, panales, etc.
    if (spoken === null) return;

    const found = hives.find(hive => {
      const match = String(hive.name).match(/\d+/);
      return match && parseInt(match[0], 10) === spoken;
    });

    if (found) {
      if ($("hive-select").value === found.id) return;

      $("hive-select").value = found.id;

      document.querySelectorAll(".hive-chip").forEach((el, index) => {
        el.classList.toggle(
          "selected",
          hives[index]?.id === found.id
        );
      });

      loadInspectionHistory(found.id);
      voiceMessage("Colmena detectada: " + found.name);

    } else {
      voiceMessage(
        "Has mencionado el número " + spoken +
        ", pero no encuentro esa colmena en este colmenar.",
        true
      );
    }
  }

  // EMPEZAR A GRABAR

  function startVoice() {
    if (!recognition) {
      voiceMessage(
        "El reconocimiento de voz no está disponible.",
        true
      );
      return;
    }

    if (!currentApiary) {
      voiceMessage(
        "Primero tienes que abrir un colmenar.",
        true
      );
      return;
    }

    $("transcript").value = "";
    $("transcript").dataset.final = "";

    $("record-status").textContent = "Iniciando micrófono...";
    isRecording = true;

    try {
      recognition.start();
    } catch (error) {
      isRecording = false;

      voiceMessage(
        "No se ha podido iniciar la grabación. Comprueba los permisos del micrófono e inténtalo de nuevo.",
        true
      );

      console.error(error);
    }
  }

  // DETENER GRABACIÓN

  function stopVoice() {
    isRecording = false;

    if (recognition) {
      try {
        recognition.stop();
      } catch (error) {
        console.warn(error);
      }
    }

    $("record-btn").classList.remove("recording");

    $("record-btn").innerHTML =
      "<span>●</span><strong>Empezar a hablar</strong>";

    $("record-status").textContent =
      "Grabación detenida · revisión aún no guardada";
  }

  // BOTÓN DE GRABACIÓN

  $("record-btn").addEventListener("click", () => {
    if (isRecording) {
      stopVoice();
    } else {
      startVoice();
    }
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

  function interpretTranscript() {
    const originalText = $("transcript").value.trim();

    if (!originalText) {
      message($("interpret-message"), "Primero dicta una revisión.", true);
      return;
    }

    const fragments = originalText
      .replace(/\n/g, ", ")
      .split(/[,.!?;]+/)
      .map(x => x.trim())
      .filter(Boolean);

    const normalized = fragments.map(normalizeText);

    const definitions = [
      {
        key: "varroa",
        field: "varroa",
        pattern: /\b(varroa|varroasis|acaro|acaros|parasitos|parasitada|parasitado|caida de varroa|tratamiento antivarroa|oxalico|acido oxalico|fondo sanitario)\b/
      },
      {
        key: "honey",
        field: "honey",
        pattern: /\b(miel|mielada|reservas de miel|panales de miel|cuadros de miel|nectar|bloqueada de miel)\b/
      },
      {
        key: "pollen",
        field: "pollen",
        pattern: /\b(polen|reservas de polen|pan de abeja|entrada de polen)\b/
      },
      {
        key: "brood",
        field: "brood",
        pattern: /\b(cria|larva|larvas|operculada|operculado|desoperculada|desoperculado|cria abierta|cria cerrada|cria sellada|pollo)\b/
      },
      {
        key: "population",
        field: "general_condition",
        pattern: /\b(poblacion|poblada|despoblada|abejas|fuerte|debil|vigorosa|muy activa|poco activa)\b/
      },
      {
        key: "free_space",
        field: "free_space",
        pattern: /\b(espacio|hueco|sitio libre|bloqueo|bloqueada|saturada|necesita cuadros|ampliar)\b/
      }
    ];

    currentLevels = {};
    currentQuantities = {};

    const used = new Set();
    let interpreted = 0;

    // NIVELES Y CANTIDADES POR APARTADO
    definitions.forEach(definition => {
      const matches = [];

      normalized.forEach((fragment, index) => {
        if (definition.pattern.test(fragment)) {
          matches.push(fragments[index]);
          used.add(index);
        }
      });

      if (!matches.length) return;

      const combined = matches.join(". ");

      setField(definition.field, combined);

      const level = getLevel(combined, definition.key);

      if (level) {
        currentLevels[definition.key] = level;
      }

      const quantity = extractQuantity(combined);

      if (quantity) {
        currentQuantities[definition.key] = quantity;
      }

      interpreted++;
    });

    // REINA
    const queenFragments = normalized
      .map((fragment, index) => ({ fragment, index }))
      .filter(item => /\b(reina|madre)\b/.test(item.fragment));

    if (queenFragments.length) {
      const queenText = queenFragments.map(x => x.fragment).join(" ");

      const negative =
        /\b(no hay reina|sin reina|no tiene reina|no he visto reina|no veo reina|no aparece la reina|no encuentro la reina|reina ausente|orfandad|huerfana)\b/.test(queenText);

      const positive =
        /\b(he visto|veo|vista|presente|esta|aparece|encontrada|localizada|tiene reina|hay reina|reina marcada)\b/.test(queenText);

      if (negative) {
        setField("queen_seen", "false");
        interpreted++;
      } else if (positive) {
        setField("queen_seen", "true");
        interpreted++;
      }

      queenFragments.forEach(x => used.add(x.index));
    }

    // HUEVOS Y PUESTA
    const eggMatches = [];

    normalized.forEach((fragment, index) => {
      if (/\b(huevo|huevos|puesta|oviposicion|celdillas con huevos)\b/.test(fragment)) {
        eggMatches.push(fragments[index]);
        used.add(index);
      }
    });

    if (eggMatches.length) {
      setField("eggs", eggMatches.join(". "));
      interpreted++;

      if (/\b(reciente|nuevos|nuevas|frescos|frescas|recien puestos)\b/.test(normalizeText(eggMatches.join(" ")))) {
        setField("eggs_age", eggMatches.join(". "));
      }
    }

    // ALIMENTACIÓN
    const feedingMatches = [];

    normalized.forEach((fragment, index) => {
      if (/\b(alimentacion|alimentar|alimento|jarabe|pasta|fondant|candi|torta|apifonda|alimentador|azucar)\b/.test(fragment)) {
        feedingMatches.push(fragments[index]);
        used.add(index);
      }
    });

    if (feedingMatches.length) {
      const feedingText = normalizeText(feedingMatches.join(" "));

      const negative =
        /\b(no he alimentado|no alimentar|sin alimentar|no le he puesto|no le puse|no he puesto alimento|no necesita alimento)\b/.test(feedingText);

      if (negative) {
        setField("feeding_done", "false");
      } else {
        setField("feeding_done", "true");
      }

      setField("feed_type", feedingMatches.join(". "));
      interpreted++;
    }

    // ESTADO GENERAL ADICIONAL
    const conditionMatches = [];

    normalized.forEach((fragment, index) => {
      if (/\b(estado general|tranquila|tranquilo|nerviosa|nervioso|agresiva|agresivo|mansedumbre|mortalidad|abejas muertas|enjambrazon|enjambre|zanganos)\b/.test(fragment)) {
        conditionMatches.push(fragments[index]);
        used.add(index);
      }
    });

    if (conditionMatches.length) {
      const existing = $("general_condition").value.trim();

      setField(
        "general_condition",
        [existing, conditionMatches.join(". ")].filter(Boolean).join(". ")
      );

      interpreted++;
    }

    // OBSERVACIONES: TEXTO NO CLASIFICADO
    const remaining = fragments.filter((fragment, index) => !used.has(index));

    if (remaining.length) {
      const existingNotes = $("notes").value.trim();

      setField(
        "notes",
        [existingNotes, remaining.join(". ")].filter(Boolean).join("\n")
      );
    }

    message(
      $("interpret-message"),
      interpreted
        ? "Interpretación completada. Se han identificado " + interpreted +
          " apartados. Comprueba los datos y guarda la revisión."
        : "No he podido clasificar los datos. Se han conservado en observaciones.",
      !interpreted
    );
  }

  // CONECTAR EL BOTÓN UNA SOLA VEZ
  $("interpret-btn").addEventListener("click", interpretTranscript);

  // GUARDAR REVISIÓN EN SUPABASE

  function getInspectionData() {
    const queenValue = $("queen_seen").value;
    const feedingValue = $("feeding_done").value;

    return {
      user_id: currentUser.id,
      hive_id: $("hive-select").value,

      queen_seen: queenValue === ""
        ? null
        : queenValue === "true",

      eggs: $("eggs").value.trim() || null,
      brood: $("brood").value.trim() || null,
      eggs_age: $("eggs_age").value.trim() || null,
      honey: $("honey").value.trim() || null,
      pollen: $("pollen").value.trim() || null,
      varroa: $("varroa").value.trim() || null,
      free_space: $("free_space").value.trim() || null,

      feeding_done: feedingValue === ""
        ? null
        : feedingValue === "true",

      feed_type: $("feed_type").value.trim() || null,
      general_condition: $("general_condition").value.trim() || null,
      notes: $("notes").value.trim() || null,

      levels: currentLevels || {},
      quantities: currentQuantities || {}
    };
  }

  async function saveInspection() {
    const button = $("save-inspection-btn");

    if (!currentUser) {
      message($("save-message"), "Debes iniciar sesión para guardar una revisión.", true);
      return;
    }

    const hiveId = $("hive-select").value;

    if (!hiveId) {
      message($("save-message"), "Selecciona una colmena antes de guardar la revisión.", true);
      return;
    }

    const inspectionData = getInspectionData();

    button.disabled = true;
    message($("save-message"), "Guardando revisión…");

    try {
      const { data, error } = await supabaseClient
        .from("inspections")
        .insert(inspectionData)
        .select()
        .single();

      if (error) throw error;

      message($("save-message"), "¡Revisión guardada correctamente!");

      await loadInspectionHistory(hiveId);

    } catch (error) {
      console.error("Error guardando revisión:", error);
      message(
        $("save-message"),
        "No se ha podido guardar la revisión: " + error.message,
        true
      );
    } finally {
      button.disabled = false;
    }
  }

  $("save-inspection-btn").addEventListener("click", saveInspection);

  // HISTORIAL DE REVISIONES

  async function loadInspectionHistory(hiveId) {
    const host = $("inspection-history");
    host.textContent = "Cargando historial…";

    const { data, error } = await supabaseClient
      .from("inspections")
      .select("id,created_at,queen_seen,eggs,brood,eggs_age,honey,pollen,varroa,free_space,feeding_done,feed_type,general_condition,notes,levels,quantities")
      .eq("hive_id", hiveId)
      .order("created_at", { ascending: false });

    if (error) {
      host.textContent = "No se ha podido cargar el historial: " + error.message;
      return;
    }

    host.innerHTML = "";

    if (!data || !data.length) {
      host.textContent = "Esta colmena todavía no tiene revisiones guardadas.";
      return;
    }

    data.forEach(inspection => {
      const card = document.createElement("div");
      card.className = "panel";

      const date = inspection.created_at
        ? new Date(inspection.created_at).toLocaleString("es-ES")
        : "Fecha no disponible";

      const heading = document.createElement("h4");
      heading.textContent = "Revisión · " + date;
      card.appendChild(heading);

      const details = [
        ["Reina vista", inspection.queen_seen === null ? "Sin indicar" : inspection.queen_seen ? "Sí" : "No"],
        ["Huevos / puesta", inspection.eggs],
        ["Cría", inspection.brood],
        ["Edad de los huevos", inspection.eggs_age],
        ["Miel", inspection.honey],
        ["Polen", inspection.pollen],
        ["Varroa", inspection.varroa],
        ["Espacio libre", inspection.free_space],
        ["Alimentación", inspection.feeding_done === null ? "Sin indicar" : inspection.feeding_done ? "Sí" : "No"],
        ["Tipo de alimento", inspection.feed_type],
        ["Estado general", inspection.general_condition],
        ["Observaciones", inspection.notes],
        ["Niveles registrados", JSON.stringify(inspection.levels || {})],
        ["Cantidades registradas", JSON.stringify(inspection.quantities || {})]
      ];

      details.forEach(([label, value]) => {
        if (value === null || value === undefined || value === "") return;

        const paragraph = document.createElement("p");
        const strong = document.createElement("strong");
        strong.textContent = label + ": ";
        paragraph.appendChild(strong);
        paragraph.appendChild(document.createTextNode(String(value)));
        card.appendChild(paragraph);
      });

      host.appendChild(card);
    });
  }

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

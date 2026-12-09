/**
 * KelasKita AI Pro Studio (Khusus Guru Pro)
 * Fitur: AI Chat Asisten Guru + AI TTS (Text-to-Speech Narasi Audio WAV)
 * Menggunakan 1 Gemini API Key yang diatur langsung oleh Developer.
 */
(function (global) {
  "use strict";

  // Konversi PCM 16-bit mono 24kHz (output Gemini TTS) -> Blob WAV siap putar & unduh
  function pcmBase64ToWavBlob(base64Pcm, sampleRate = 24000) {
    const binStr = atob(base64Pcm);
    const pcmLen = binStr.length;
    const buffer = new ArrayBuffer(44 + pcmLen);
    const view = new DataView(buffer);

    const writeStr = (offset, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + pcmLen, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true); // Subchunk1Size (PCM)
    view.setUint16(20, 1, true);  // AudioFormat (1 = PCM)
    view.setUint16(22, 1, true);  // NumChannels (1 = Mono)
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // ByteRate
    view.setUint16(32, 2, true);  // BlockAlign
    view.setUint16(34, 16, true); // BitsPerSample
    writeStr(36, "data");
    view.setUint32(40, pcmLen, true);

    const bytes = new Uint8Array(buffer, 44);
    for (let i = 0; i < pcmLen; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  async function discoverAvailableModels(apiKey, filterFn) {
    try {
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
      if (!resp.ok) return [];
      const data = await resp.json();
      const list = Array.isArray(data.models) ? data.models : [];
      return list
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
        .map((m) => String(m.name || "").replace(/^models\//, ""))
        .filter(filterFn);
    } catch (e) {
      return [];
    }
  }

  async function callGeminiChat(apiKey, historyMessages, userPrompt) {
    if (!apiKey) {
      throw new Error("API Key AI belum dipasang oleh Developer.");
    }
    const systemInstruction = {
      parts: [{
        text: "Kamu adalah Asisten AI Guru Pro di aplikasi KelasKita. Bantu guru Indonesia membuat materi pelajaran yang jelas, RPP, dan soal pilihan ganda/isian. Jika guru meminta soal, gunakan format rapi: nomor '1.', pilihan 'A.' 'B.' 'C.' 'D.', dan baris 'Kunci: A' agar bisa langsung dipakai di Mode 1 Lembar Word."
      }]
    };

    const contents = [];
    (historyMessages || []).slice(-8).forEach((m) => {
      contents.push({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.text }]
      });
    });
    contents.push({ role: "user", parts: [{ text: userPrompt }] });

    // Prioritaskan model terbaru + deteksi otomatis dari API jika ada perubahan nama model di masa depan
    const candidateModels = ["gemini-3.8-flash", "gemini-2.5-flash", "gemini-2.5-flash-lite"];
    const discovered = await discoverAvailableModels(apiKey, (name) => /gemini/i.test(name) && !/tts|embedding|imagen|veo|vision/i.test(name));
    discovered.forEach((m) => {
      if (!candidateModels.includes(m)) candidateModels.push(m);
    });

    let lastErr = null;
    for (const model of candidateModels) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ systemInstruction, contents })
        });
        const data = await resp.json();
        if (!resp.ok) {
          lastErr = new Error((data.error && data.error.message) || `HTTP ${resp.status}`);
          continue;
        }
        const text = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts
          ? data.candidates[0].content.parts.map((p) => p.text || "").join("")
          : "";
        if (text) return text.trim();
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("Gagal menghubungi layanan AI.");
  }

  async function callGeminiTTS(apiKey, text, voiceName = "Kore", styleHint = "Ramah dan jelas seperti guru mengajar") {
    if (!apiKey) {
      throw new Error("API Key AI belum dipasang oleh Developer.");
    }
    const promptText = `Bacakan naskah berikut dalam Bahasa Indonesia dengan gaya ${styleHint}:\n\n${text}`;
    const ttsModels = ["gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"];
    const discoveredTts = await discoverAvailableModels(apiKey, (name) => /tts/i.test(name));
    discoveredTts.forEach((m) => {
      if (!ttsModels.includes(m)) ttsModels.push(m);
    });

    let lastErr = null;
    for (const model of ttsModels) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: promptText }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: voiceName || "Kore" }
                }
              }
            }
          })
        });
        const data = await resp.json();
        if (!resp.ok) {
          lastErr = new Error((data.error && data.error.message) || `HTTP ${resp.status}`);
          continue;
        }
        const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
        const inline = parts && parts.find((p) => p.inlineData && p.inlineData.data);
        if (!inline) continue;
        const mime = inline.inlineData.mimeType || "audio/L16;rate=24000";
        if (mime.includes("L16") || mime.includes("pcm")) {
          const rateMatch = mime.match(/rate=(\d+)/);
          const rate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
          const wavBlob = pcmBase64ToWavBlob(inline.inlineData.data, rate);
          return URL.createObjectURL(wavBlob);
        }
        const bin = atob(inline.inlineData.data);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return URL.createObjectURL(new Blob([arr], { type: mime }));
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("Gagal membuat audio TTS AI. Coba gunakan tombol Baca Cepat (Offline).");
  }

  function speakOfflineTTS(text, rate = 1.0) {
    if (!("speechSynthesis" in global)) {
      throw new Error("Perangkat tidak mendukung suara offline.");
    }
    global.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "id-ID";
    utter.rate = rate;
    global.speechSynthesis.speak(utter);
  }

  global.KelasKitaAI = {
    chat: callGeminiChat,
    tts: callGeminiTTS,
    speakOffline: speakOfflineTTS,
    stopOffline: () => { if ("speechSynthesis" in global) global.speechSynthesis.cancel(); },
    VOICES: [
      { id: "Kore", label: "Kore — Jernih & Edukatif (Wanita)" },
      { id: "Aoede", label: "Aoede — Lembut & Ramah (Wanita)" },
      { id: "Puck", label: "Puck — Ceria & Enerjik (Pria)" },
      { id: "Charon", label: "Charon — Tegas & Formal (Pria)" },
      { id: "Fenrir", label: "Fenrir — Narator Berwibawa (Pria)" }
    ]
  };
})(window);

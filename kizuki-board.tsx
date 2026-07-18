import { useState, useEffect, useRef } from "react";
import { Pin, X, Settings, Check, Camera, AlertTriangle, Flame, Filter } from "lucide-react";

const STORAGE_ENTRIES = "kizuki-board:entries";
const STORAGE_SETTINGS = "kizuki-board:settings";
const PHOTO_PREFIX = "photo:";
const FREQ_WARN = 3;

const CATEGORIES = ["掃除", "洗濯", "ゴミ出し", "その他"];

const PERSON_COLORS = {
  a: { pin: "#4F7C74", tint: "#EAF2F0" },
  b: { pin: "#B1667A", tint: "#F7ECEF" },
};

function hashRotation(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return ((h % 60) - 30) / 10;
}

function normalize(s) {
  return s.trim().replace(/\s+/g, "").replace(/[。！!？?、,.]/g, "");
}

function formatDate(ts) {
  const d = new Date(ts);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return (
    d.toLocaleDateString("ja-JP", {
      year: sameYear ? undefined : "numeric",
      month: "numeric",
      day: "numeric",
    }) +
    " " +
    d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
  );
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 900;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.6));
      };
      img.onerror = () => reject(new Error("image load failed"));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error("file read failed"));
    reader.readAsDataURL(file);
  });
}

function getGroups(entries) {
  const map = {};
  for (const e of entries) {
    const key = normalize(e.content);
    if (!key) continue;
    if (!map[key]) map[key] = { count: 0, latest: e.content, latestAt: e.createdAt };
    map[key].count += 1;
    if (e.createdAt > map[key].latestAt) {
      map[key].latest = e.content;
      map[key].latestAt = e.createdAt;
    }
  }
  return map;
}

export default function KizukiBoard() {
  const [entries, setEntries] = useState([]);
  const [photos, setPhotos] = useState({});
  const [names, setNames] = useState({ a: "佑太", b: "紗季" });
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState("all");
  const [contentFilter, setContentFilter] = useState(null);
  const [content, setContent] = useState("");
  const [person, setPerson] = useState("a");
  const [category, setCategory] = useState(null);
  const [pendingPhoto, setPendingPhoto] = useState(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [draftNames, setDraftNames] = useState({ a: "佑太", b: "紗季" });
  const [error, setError] = useState("");
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    (async () => {
      let loadedEntries = [];
      try {
        const e = await window.storage.get(STORAGE_ENTRIES, true);
        if (e) loadedEntries = JSON.parse(e.value);
      } catch (err) {
        // no entries yet
      }
      setEntries(loadedEntries);
      try {
        const s = await window.storage.get(STORAGE_SETTINGS, true);
        if (s) {
          const parsed = JSON.parse(s.value);
          setNames(parsed);
          setDraftNames(parsed);
        }
      } catch (err) {
        // no settings yet
      }
      const withPhoto = loadedEntries.filter((e) => e.hasPhoto);
      if (withPhoto.length) {
        const results = await Promise.all(
          withPhoto.map(async (e) => {
            try {
              const p = await window.storage.get(PHOTO_PREFIX + e.id, true);
              return [e.id, p ? p.value : null];
            } catch (err) {
              return [e.id, null];
            }
          })
        );
        const map = {};
        results.forEach(([id, val]) => {
          if (val) map[id] = val;
        });
        setPhotos(map);
      }
      setLoaded(true);
    })();
  }, []);

  async function persistEntries(next) {
    setEntries(next);
    try {
      await window.storage.set(STORAGE_ENTRIES, JSON.stringify(next), true);
    } catch (err) {
      setError("保存に失敗しました。もう一度お試しください。");
    }
  }

  async function persistNames(next) {
    setNames(next);
    try {
      await window.storage.set(STORAGE_SETTINGS, JSON.stringify(next), true);
    } catch (err) {
      setError("保存に失敗しました。もう一度お試しください。");
    }
  }

  async function handlePhotoSelect(ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    setPhotoLoading(true);
    try {
      const dataUrl = await compressImage(file);
      setPendingPhoto(dataUrl);
    } catch (err) {
      setError("写真の読み込みに失敗しました。");
    } finally {
      setPhotoLoading(false);
      ev.target.value = "";
    }
  }

  async function addEntry() {
    const text = content.trim();
    if (!text) return;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const entry = {
      id,
      content: text,
      person,
      category,
      createdAt: Date.now(),
      hasPhoto: !!pendingPhoto,
    };
    if (pendingPhoto) {
      try {
        await window.storage.set(PHOTO_PREFIX + id, pendingPhoto, true);
        setPhotos((prev) => ({ ...prev, [id]: pendingPhoto }));
      } catch (err) {
        setError("写真の保存に失敗しました。メモだけ保存します。");
        entry.hasPhoto = false;
      }
    }
    await persistEntries([entry, ...entries]);
    setContent("");
    setCategory(null);
    setPendingPhoto(null);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  }

  async function removeEntry(e) {
    persistEntries(entries.filter((x) => x.id !== e.id));
    if (e.hasPhoto) {
      try {
        await window.storage.delete(PHOTO_PREFIX + e.id, true);
      } catch (err) {
        // best effort
      }
    }
  }

  function saveSettings() {
    const a = draftNames.a.trim() || "佑太";
    const b = draftNames.b.trim() || "紗季";
    persistNames({ a, b });
    setShowSettings(false);
  }

  const groups = getGroups(entries);
  const draftKey = normalize(content);
  const draftExistingCount = draftKey ? (groups[draftKey]?.count || 0) : 0;

  const topGroups = Object.entries(groups)
    .filter(([, g]) => g.count >= 2)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 4);

  const visible = entries.filter((e) => {
    if (filter !== "all" && e.person !== filter) return false;
    if (contentFilter && normalize(e.content) !== contentFilter) return false;
    return true;
  });
  const countA = entries.filter((e) => e.person === "a").length;
  const countB = entries.filter((e) => e.person === "b").length;

  if (!loaded) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#EDE6D6" }}>
        <div className="text-sm" style={{ color: "#8A7A5F", fontFamily: "'Zen Maru Gothic', sans-serif" }}>
          読み込み中…
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen w-full"
      style={{
        background: "#EDE6D6",
        fontFamily: "'Zen Maru Gothic', 'Hiragino Maru Gothic ProN', sans-serif",
      }}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Kosugi+Maru&family=Zen+Maru+Gothic:wght@400;500;700&display=swap');
        .board-texture {
          background-image: radial-gradient(circle, rgba(139,111,71,0.14) 1px, transparent 1px);
          background-size: 18px 18px;
        }
        .note-card { transition: transform 0.15s ease, box-shadow 0.15s ease; }
        .note-card:active { transform: scale(0.98) rotate(0deg) !important; }
        @keyframes pinDrop {
          0% { opacity: 0; transform: translateY(-14px) scale(0.9); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        .note-enter { animation: pinDrop 0.28s ease-out; }
        textarea:focus, button:focus-visible, input:focus-visible {
          outline: 2px solid #C98A3E;
          outline-offset: 2px;
        }
      `}</style>

      {/* Header */}
      <header className="px-5 pt-7 pb-4 max-w-2xl mx-auto">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl tracking-wide" style={{ fontFamily: "'Kosugi Maru', sans-serif", color: "#3B3229" }}>
              きづきボード
            </h1>
            <p className="text-sm mt-1" style={{ color: "#8A7A5F" }}>
              ふたりの「気づいたこと」を貼っておく場所
            </p>
            <p className="text-xs mt-1" style={{ color: "#B5A88C" }}>
              このリンクを開いた人同士でボードを共有します
            </p>
          </div>
          <button
            onClick={() => {
              setDraftNames(names);
              setShowSettings(true);
            }}
            className="p-2 rounded-full active:scale-95 transition"
            style={{ color: "#8A7A5F" }}
            aria-label="名前の設定"
          >
            <Settings size={22} />
          </button>
        </div>
      </header>

      {/* Frequent items panel */}
      {topGroups.length > 0 && (
        <div className="px-5 max-w-2xl mx-auto mb-4">
          <div className="rounded-2xl p-4" style={{ background: "#FBF0DE", border: "1px solid #EAD9B0" }}>
            <div className="flex items-center gap-1.5 mb-2">
              <Flame size={15} style={{ color: "#C98A3E" }} />
              <span className="text-xs font-medium" style={{ color: "#8A6A34" }}>
                よく指摘されること
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {topGroups.map(([key, g]) => (
                <button
                  key={key}
                  onClick={() => setContentFilter(contentFilter === key ? null : key)}
                  className="text-xs px-2.5 py-1.5 rounded-lg text-left transition"
                  style={{
                    background: contentFilter === key ? "#3B3229" : "#FFFDF8",
                    color: contentFilter === key ? "#FFFDF8" : "#3B3229",
                    border: "1px solid #EAD9B0",
                    maxWidth: "220px",
                  }}
                >
                  {g.latest}（{g.count}回）
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Add form */}
      <div className="px-5 max-w-2xl mx-auto">
        <div className="rounded-2xl p-4" style={{ background: "#FFFDF8", boxShadow: "0 2px 10px rgba(139,111,71,0.15)" }}>
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = e.target.scrollHeight + "px";
            }}
            placeholder="例: シンクに洗い物が溜まってた"
            rows={2}
            className="w-full resize-none text-base leading-relaxed bg-transparent"
            style={{ color: "#3B3229", fontFamily: "inherit" }}
          />

          {draftExistingCount > 0 && (
            <div
              className="flex items-center gap-1.5 mt-1 text-xs px-2 py-1 rounded-lg"
              style={{
                background: draftExistingCount + 1 >= FREQ_WARN ? "#FBEAE7" : "#F1ECDF",
                color: draftExistingCount + 1 >= FREQ_WARN ? "#B5453A" : "#8A7A5F",
              }}
            >
              <AlertTriangle size={13} />
              同じような内容が過去に{draftExistingCount}回あります
              {draftExistingCount + 1 >= FREQ_WARN ? "。そろそろ話し合ってみては？" : ""}
            </div>
          )}

          {pendingPhoto && (
            <div className="relative inline-block mt-3">
              <img src={pendingPhoto} alt="添付プレビュー" className="h-24 rounded-lg object-cover" />
              <button
                onClick={() => setPendingPhoto(null)}
                className="absolute -top-2 -right-2 rounded-full p-1"
                style={{ background: "#3B3229", color: "#FFFDF8" }}
                aria-label="写真を削除"
              >
                <X size={12} />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2 mt-3 flex-wrap">
            {["a", "b"].map((p) => (
              <button
                key={p}
                onClick={() => setPerson(p)}
                className="px-3 py-1.5 rounded-full text-sm font-medium transition"
                style={{
                  background: person === p ? PERSON_COLORS[p].pin : "#F1ECDF",
                  color: person === p ? "#FFFDF8" : "#8A7A5F",
                }}
              >
                {names[p]}が気づいた
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 mt-2 flex-wrap">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                onClick={() => setCategory(category === c ? null : c)}
                className="px-2.5 py-1 rounded-full text-xs transition"
                style={{
                  background: category === c ? "#3B3229" : "transparent",
                  color: category === c ? "#FFFDF8" : "#A99B82",
                  border: `1px solid ${category === c ? "#3B3229" : "#DCD2BC"}`,
                }}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="flex justify-between items-center mt-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePhotoSelect}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={photoLoading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-full text-sm transition disabled:opacity-50"
              style={{ color: "#8A7A5F", border: "1px solid #DCD2BC" }}
            >
              <Camera size={15} />
              {photoLoading ? "処理中…" : pendingPhoto ? "写真を変更" : "写真を追加"}
            </button>
            <button
              onClick={addEntry}
              disabled={!content.trim()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium transition active:scale-95 disabled:opacity-40"
              style={{ background: "#C98A3E", color: "#FFFDF8" }}
            >
              <Pin size={15} />
              ボードに貼る
            </button>
          </div>
        </div>
      </div>

      {/* Filters + count */}
      <div className="px-5 max-w-2xl mx-auto mt-5 flex items-center justify-between flex-wrap gap-2">
        <div className="flex gap-2 flex-wrap">
          {[
            { key: "all", label: "すべて" },
            { key: "a", label: names.a },
            { key: "b", label: names.b },
          ].map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className="px-3 py-1 rounded-full text-sm transition"
              style={{
                background: filter === f.key ? "#3B3229" : "transparent",
                color: filter === f.key ? "#FFFDF8" : "#8A7A5F",
                border: `1px solid ${filter === f.key ? "#3B3229" : "#DCD2BC"}`,
              }}
            >
              {f.label}
            </button>
          ))}
          {contentFilter && (
            <button
              onClick={() => setContentFilter(null)}
              className="flex items-center gap-1 px-3 py-1 rounded-full text-sm"
              style={{ background: "#3B3229", color: "#FFFDF8" }}
            >
              <Filter size={12} />
              絞り込み解除
            </button>
          )}
        </div>
        <span className="text-xs" style={{ color: "#A99B82" }}>
          全{entries.length}件（{names.a} {countA} / {names.b} {countB}）
        </span>
      </div>

      {/* Board */}
      <div className="board-texture px-5 pt-5 pb-16 max-w-2xl mx-auto mt-4">
        {visible.length === 0 ? (
          <div className="text-center py-16">
            <p className="text-sm" style={{ color: "#A99B82" }}>
              {entries.length === 0
                ? "まだメモがありません。最初の気づきを貼ってみましょう。"
                : "このフィルターに一致するメモはありません。"}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {visible.map((e) => {
              const rot = hashRotation(e.id);
              const colors = PERSON_COLORS[e.person];
              const groupCount = groups[normalize(e.content)]?.count || 1;
              const isFrequent = groupCount >= FREQ_WARN;
              return (
                <div
                  key={e.id}
                  className="note-card note-enter relative rounded-lg p-4 pt-6"
                  style={{
                    background: colors.tint,
                    transform: `rotate(${rot}deg)`,
                    boxShadow: isFrequent
                      ? "0 3px 10px rgba(181,69,58,0.35)"
                      : "0 3px 8px rgba(139,111,71,0.25)",
                    border: isFrequent ? "1.5px solid #C9695A" : "1.5px solid transparent",
                  }}
                >
                  <div
                    className="absolute -top-2 left-1/2 -translate-x-1/2 w-4 h-4 rounded-full"
                    style={{ background: colors.pin, boxShadow: "0 2px 3px rgba(0,0,0,0.3)" }}
                  />
                  <button
                    onClick={() => removeEntry(e)}
                    className="absolute top-2 right-2 p-1 rounded-full active:scale-90 transition"
                    style={{ color: "#B5A88C" }}
                    aria-label="削除"
                  >
                    <X size={15} />
                  </button>

                  {isFrequent && (
                    <div
                      className="flex items-center gap-1 text-xs font-medium mb-1.5 px-2 py-0.5 rounded-full w-fit"
                      style={{ background: "#C9695A", color: "#FFFDF8" }}
                    >
                      <AlertTriangle size={11} />
                      {groupCount}回目
                    </div>
                  )}

                  {e.hasPhoto && photos[e.id] && (
                    <img
                      src={photos[e.id]}
                      alt="添付写真"
                      className="w-full rounded-md mb-2 object-cover"
                      style={{ maxHeight: "160px" }}
                    />
                  )}

                  <p className="text-sm leading-relaxed pr-4" style={{ color: "#3B3229", whiteSpace: "pre-wrap" }}>
                    {e.content}
                  </p>
                  <div className="flex items-center justify-between mt-3">
                    <span className="text-xs font-medium px-2 py-0.5 rounded-full" style={{ background: colors.pin, color: "#FFFDF8" }}>
                      {names[e.person]}
                    </span>
                    <div className="flex items-center gap-2">
                      {e.category && (
                        <span className="text-xs" style={{ color: "#8A7A5F" }}>
                          {e.category}
                        </span>
                      )}
                      <span className="text-xs" style={{ color: "#A99B82" }}>
                        {formatDate(e.createdAt)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div
          className="fixed bottom-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full text-sm"
          style={{ background: "#3B3229", color: "#FFFDF8" }}
          onClick={() => setError("")}
        >
          {error}
        </div>
      )}

      {/* Settings modal */}
      {showSettings && (
        <div
          className="fixed inset-0 flex items-end sm:items-center justify-center p-4"
          style={{ background: "rgba(59,50,41,0.4)" }}
          onClick={() => setShowSettings(false)}
        >
          <div className="w-full max-w-sm rounded-2xl p-5" style={{ background: "#FFFDF8" }} onClick={(ev) => ev.stopPropagation()}>
            <h2 className="text-lg mb-4" style={{ fontFamily: "'Kosugi Maru', sans-serif", color: "#3B3229" }}>
              呼び方を設定
            </h2>
            <label className="block text-xs mb-1" style={{ color: "#8A7A5F" }}>
              ひとり目
            </label>
            <input
              value={draftNames.a}
              onChange={(e) => setDraftNames({ ...draftNames, a: e.target.value })}
              className="w-full mb-3 px-3 py-2 rounded-lg text-sm"
              style={{ border: "1px solid #DCD2BC", color: "#3B3229" }}
              maxLength={10}
            />
            <label className="block text-xs mb-1" style={{ color: "#8A7A5F" }}>
              ふたり目
            </label>
            <input
              value={draftNames.b}
              onChange={(e) => setDraftNames({ ...draftNames, b: e.target.value })}
              className="w-full mb-4 px-3 py-2 rounded-lg text-sm"
              style={{ border: "1px solid #DCD2BC", color: "#3B3229" }}
              maxLength={10}
            />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowSettings(false)} className="px-4 py-2 rounded-full text-sm" style={{ color: "#8A7A5F" }}>
                キャンセル
              </button>
              <button onClick={saveSettings} className="flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium" style={{ background: "#C98A3E", color: "#FFFDF8" }}>
                <Check size={15} />
                保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

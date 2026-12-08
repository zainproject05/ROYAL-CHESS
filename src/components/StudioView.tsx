import { useState } from 'react';
import {
  ArrowLeft,
  Box,
  Check,
  Crown,
  Grid,
  Layers,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  CHESS_ARENAS,
  CHESS_BOARDS,
  CHESS_TABLES,
  PIECE_SETS,
  TRANSLATIONS,
} from '../shared/catalog';
import { saveUserPreferences } from '../services/supabaseService';
import { useGameStore } from '../store/useGameStore';
import { ChessScene3D } from '../three/ChessScene3D';

type StudioTab = 'pieces' | 'boards' | 'tables' | 'arenas';

export function StudioView() {
  const {
    uid,
    activePieceSet,
    activeBoard,
    activeTable,
    activeArena,
    setActivePieceSet,
    setActiveBoard,
    setActiveTable,
    setActiveArena,
    resetCustomizationDefaults,
    setScreen,
    preferences,
    showToast,
  } = useGameStore();

  const [tab, setTab] = useState<StudioTab>('pieces');
  const [saving, setSaving] = useState(false);
  const [fullscreenPreview, setFullscreenPreview] = useState(false);

  const lang = preferences.language || 'en';
  const t = TRANSLATIONS[lang];

  const currentPieceSpec = PIECE_SETS.find((p) => p.id === activePieceSet) || PIECE_SETS[0];
  const currentBoardSpec = CHESS_BOARDS.find((b) => b.id === activeBoard) || CHESS_BOARDS[0];
  const currentTableSpec = CHESS_TABLES.find((tbl) => tbl.id === activeTable) || CHESS_TABLES[0];
  const currentArenaSpec = CHESS_ARENAS.find((a) => a.id === activeArena) || CHESS_ARENAS[0];

  const totalCombinations =
    PIECE_SETS.length * CHESS_BOARDS.length * CHESS_TABLES.length * CHESS_ARENAS.length;

  const handleEquipAndSave = async () => {
    if (!uid) {
      showToast('Loadout equipped for this session. Sign in with Google to save to cloud.', 'info');
      return;
    }
    setSaving(true);
    try {
      await saveUserPreferences({
        ...preferences,
        uid,
        pieceSet: activePieceSet,
        boardDesign: activeBoard,
        tableDesign: activeTable,
        arenaDesign: activeArena,
      });
      showToast('Customisation loadout saved to your Royal Chess profile.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save customisation.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    resetCustomizationDefaults();
    showToast('Reset to Royal Sovereign & Grandmaster Club defaults.', 'info');
  };

  const activeSpecSummary =
    tab === 'pieces'
      ? {
          title: lang === 'id' ? currentPieceSpec.nameId : currentPieceSpec.name,
          subtitle: currentPieceSpec.subtitle,
          description: currentPieceSpec.description,
        }
      : tab === 'boards'
        ? {
            title: lang === 'id' ? currentBoardSpec.nameId : currentBoardSpec.name,
            subtitle: currentBoardSpec.subtitle,
            description: currentBoardSpec.description,
          }
        : tab === 'tables'
          ? {
              title: lang === 'id' ? currentTableSpec.nameId : currentTableSpec.name,
              subtitle: currentTableSpec.subtitle,
              description: currentTableSpec.description,
            }
          : {
              title: lang === 'id' ? currentArenaSpec.nameId : currentArenaSpec.name,
              subtitle: currentArenaSpec.subtitle,
              description: currentArenaSpec.description,
            };

  return (
    <div className="relative w-full h-screen bg-[#08090D] overflow-hidden flex flex-col lg:flex-row">
      {/* Live Interactive 3D Viewport (OrbitControls enabled ONLY in Studio) */}
      <div className={`relative flex-1 ${fullscreenPreview ? 'h-full' : 'h-[52vh] lg:h-full'}`}>
        <ChessScene3D
          mode="studio"
          pieceSetId={activePieceSet}
          boardId={activeBoard}
          tableId={activeTable}
          arenaId={activeArena}
          graphicsQuality={preferences.graphicsQuality}
          highContrastBoard={preferences.highContrastBoard}
          showCoordinates={preferences.showCoordinates}
          reducedMotion={preferences.reducedMotion}
        />

        {/* Top-Left Back & Controls */}
        <div className="absolute top-4 left-4 right-4 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="flex items-center gap-2.5 pointer-events-auto">
            <button
              type="button"
              onClick={() => setScreen('lobby')}
              className="rc-glass px-3.5 py-2 rounded-xl text-xs sm:text-sm text-[#F4F4F5] flex items-center gap-2 hover:border-[#D4AF37]/60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-[#D4AF37]" />
              <span>{t.lobby}</span>
            </button>
            <div className="rc-glass px-3.5 py-2 rounded-xl hidden sm:block">
              <p className="text-xs text-[#D4AF37] font-semibold">
                3D Customisation Studio · {totalCombinations.toLocaleString()} Combinations
              </p>
              <p className="text-[11px] text-[#9297A3]">Drag to Orbit · Scroll to Zoom</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setFullscreenPreview((v) => !v)}
            className="pointer-events-auto rc-glass px-3 py-2 rounded-xl text-xs text-[#E8D5A3] flex items-center gap-1.5 hover:border-[#D4AF37]/60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {fullscreenPreview ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Preview</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Fullscreen Preview</span>
              </>
            )}
          </button>
        </div>

        {/* Bottom-Left Loadout Details + Bottom Watermark */}
        <div className="pointer-events-none absolute bottom-4 left-4 right-4 z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          {!fullscreenPreview && (
            <div className="hidden md:block rc-glass px-4 py-3 rounded-2xl max-w-md pointer-events-auto">
              <p className="text-[11px] font-mono text-[#D4AF37] uppercase tracking-wider">
                {activeSpecSummary.subtitle}
              </p>
              <p className="font-display text-base font-semibold text-[#F4F4F5] mt-0.5">
                {activeSpecSummary.title}
              </p>
              <p className="text-xs text-[#9297A3] mt-1 leading-relaxed">
                {activeSpecSummary.description}
              </p>
            </div>
          )}
          <span className="text-[10px] font-mono tracking-[0.14em] text-[#9297A3]/80 ml-auto">
            {t.watermark}
          </span>
        </div>
      </div>

      {/* Right 4-Part Customisation Panel */}
      {!fullscreenPreview && (
        <aside className="w-full lg:w-[440px] h-[48vh] lg:h-full bg-[#0C0E14] border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col z-10">
          {/* 4-Category Tabs */}
          <div className="p-3.5 border-b border-white/10 space-y-2.5">
            <div className="flex items-center justify-between text-xs px-1">
              <span className="font-display text-sm text-[#E8D5A3] flex items-center gap-1.5">
                <Crown className="w-4 h-4 text-[#D4AF37]" />
                ROYAL STUDIO
              </span>
              <span className="font-mono text-[11px] text-[#9297A3]">12 × 10 × 8 × 10</span>
            </div>

            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl rc-neu-recessed">
              {(
                [
                  { id: 'pieces', label: 'Pieces', count: PIECE_SETS.length, icon: Sparkles },
                  { id: 'boards', label: 'Boards', count: CHESS_BOARDS.length, icon: Grid },
                  { id: 'tables', label: 'Tables', count: CHESS_TABLES.length, icon: Box },
                  { id: 'arenas', label: 'Arenas', count: CHESS_ARENAS.length, icon: Layers },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`py-2 px-1.5 rounded-lg text-[11px] font-medium flex flex-col sm:flex-row items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#D4AF37] text-[#08090D]'
                        : 'text-[#9297A3] hover:text-[#F4F4F5]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {item.label} ({item.count})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collection Cards */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
            {tab === 'pieces' &&
              PIECE_SETS.map((ps, idx) => {
                const selected = activePieceSet === ps.id;
                return (
                  <button
                    key={ps.id}
                    type="button"
                    onClick={() => setActivePieceSet(ps.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#D4AF37]/12 border-[#D4AF37]/75'
                        : 'rc-neu-surface hover:border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex -space-x-1 shrink-0">
                          <span
                            className="w-4 h-4 rounded-full border border-white/30"
                            style={{ backgroundColor: ps.whitePrimary }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-white/30"
                            style={{ backgroundColor: ps.blackPrimary }}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F4F4F5] truncate">
                            {String(idx + 1).padStart(2, '0')}. {lang === 'id' ? ps.nameId : ps.name}
                          </p>
                          <p className="text-xs text-[#9297A3] truncate">{ps.subtitle}</p>
                        </div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-[#D4AF37] shrink-0" />}
                    </div>
                  </button>
                );
              })}

            {tab === 'boards' &&
              CHESS_BOARDS.map((bd, idx) => {
                const selected = activeBoard === bd.id;
                return (
                  <button
                    key={bd.id}
                    type="button"
                    onClick={() => setActiveBoard(bd.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#D4AF37]/12 border-[#D4AF37]/75'
                        : 'rc-neu-surface hover:border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex -space-x-1 shrink-0">
                          <span
                            className="w-4 h-4 rounded-sm border border-white/25"
                            style={{ backgroundColor: bd.lightHex }}
                          />
                          <span
                            className="w-4 h-4 rounded-sm border border-white/25"
                            style={{ backgroundColor: bd.darkHex }}
                          />
                          <span
                            className="w-4 h-4 rounded-sm border border-white/25"
                            style={{ backgroundColor: bd.inlayHex }}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F4F4F5] truncate">
                            {String(idx + 1).padStart(2, '0')}. {lang === 'id' ? bd.nameId : bd.name}
                          </p>
                          <p className="text-xs text-[#9297A3] truncate">
                            {bd.finish.toUpperCase()} · {bd.subtitle}
                          </p>
                        </div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-[#D4AF37] shrink-0" />}
                    </div>
                  </button>
                );
              })}

            {tab === 'tables' &&
              CHESS_TABLES.map((tbl, idx) => {
                const selected = activeTable === tbl.id;
                return (
                  <button
                    key={tbl.id}
                    type="button"
                    onClick={() => setActiveTable(tbl.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#D4AF37]/12 border-[#D4AF37]/75'
                        : 'rc-neu-surface hover:border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex -space-x-1 shrink-0">
                          <span
                            className="w-4 h-4 rounded-full border border-white/25"
                            style={{ backgroundColor: tbl.surfaceHex }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-white/25"
                            style={{ backgroundColor: tbl.trimHex }}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F4F4F5] truncate">
                            {String(idx + 1).padStart(2, '0')}. {lang === 'id' ? tbl.nameId : tbl.name}
                          </p>
                          <p className="text-xs text-[#9297A3] truncate">{tbl.subtitle}</p>
                        </div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-[#D4AF37] shrink-0" />}
                    </div>
                  </button>
                );
              })}

            {tab === 'arenas' &&
              CHESS_ARENAS.map((ar, idx) => {
                const selected = activeArena === ar.id;
                return (
                  <button
                    key={ar.id}
                    type="button"
                    onClick={() => setActiveArena(ar.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#103C32]/40 border-[#D4AF37]/75'
                        : 'rc-neu-surface hover:border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-5 h-5 rounded-md border border-white/20 shrink-0"
                          style={{
                            background: `linear-gradient(135deg, ${ar.skyTopHex}, ${ar.rimLightHex})`,
                          }}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F4F4F5] truncate">
                            {String(idx + 1).padStart(2, '0')}. {lang === 'id' ? ar.nameId : ar.name}
                          </p>
                          <p className="text-xs text-[#9297A3] truncate">{ar.subtitle}</p>
                        </div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-[#D4AF37] shrink-0" />}
                    </div>
                  </button>
                );
              })}
          </div>

          {/* Actions Footer */}
          <div className="p-3.5 border-t border-white/10 bg-[#0A0C11] flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="rc-btn-neu px-3.5 py-2.5 rounded-xl text-xs text-[#9297A3] hover:text-[#F4F4F5] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={handleEquipAndSave}
              disabled={saving}
              className="rc-btn-gold flex-1 py-2.5 rounded-xl text-sm tracking-wide cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving Loadout...' : uid ? 'Save & Equip Loadout' : 'Apply for Session'}
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}

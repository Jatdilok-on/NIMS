'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Database,
  Download,
  FilePlus2,
  ImagePlus,
  Loader2,
  PenTool,
  Plus,
  Printer,
  Save,
  Square,
  Minus,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Site } from '@/lib/types';

export type AcceptanceResult = 'PASS' | 'FAIL' | 'NA';

export interface AcceptanceSubItem {
  id: string;
  code: string;
  text: string;
}

export interface AcceptanceTopic {
  id: string;
  no: string;
  title: string;
  result: AcceptanceResult;
  remark: string;
  subItems: AcceptanceSubItem[];
}

export interface AcceptancePhotoEntry {
  id: string;
  topicNo: string;
  sectionTitle: string;
  caption: string;
  imageDataUrl: string;
}

export interface AcceptanceIpRow {
  id: string;
  name: string;
  model: string;
  ip: string;
  extras?: Record<string, string>;
}

export interface AcceptanceSigner {
  id: string;
  name: string;
  position: string;
  roleLabel: string;
  date: string;
  signatureDataUrl?: string;
}

export interface AcceptancePayload {
  topics: AcceptanceTopic[];
  photoEntries: AcceptancePhotoEntry[];
  networkDiagramTitle: string;
  networkDiagramDataUrl: string;
  floorPlanTitle: string;
  floorPlanDataUrl: string;
  ipRows: AcceptanceIpRow[];
  ipExtraColumns?: string[];
  additionalNotes: string;
  recommendations: string;
  customerLogoDataUrl: string;
  amwSigners: AcceptanceSigner[];
  customerSigners: AcceptanceSigner[];
}

export interface AcceptanceDocumentRecord {
  id: string;
  siteId: string;
  title: string;
  documentNo: string;
  customerName: string;
  projectOwner: string;
  acceptanceDate: string;
  handedOverBy: string;
  proposalRef: string;
  payloadJson: AcceptancePayload;
  createdByName?: string | null;
  updatedAt: string;
  site?: { id: string; siteCode: string; siteName: string };
}

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

export function createDefaultAcceptancePayload(): AcceptancePayload {
  return {
    topics: [
      {
        id: uid(),
        no: '1',
        title: 'ปรับปรุงระบบเครือข่ายและติดตั้งอุปกรณ์',
        result: 'PASS',
        remark: '',
        subItems: [
          { id: uid(), code: '1.1', text: 'ติดตั้งตู้ Rack พร้อมอุปกรณ์ Switch, Accessories และระบบไฟฟ้าภายใน' },
          { id: uid(), code: '1.2', text: 'ติดตั้งท่อ EMT และเดินสาย UTP / Fiber Optic เชื่อมต่อระบบ' },
          { id: uid(), code: '1.3', text: 'ติดตั้ง Access Point และทดสอบการเชื่อมต่อสัญญาณ Wi-Fi' },
        ],
      },
      {
        id: uid(),
        no: '2',
        title: 'Network Information',
        result: 'PASS',
        remark: '',
        subItems: [
          { id: uid(), code: '2.1', text: 'Network Diagram' },
          { id: uid(), code: '2.2', text: 'Network Floor Plan' },
          { id: uid(), code: '2.3', text: 'IP Address List' },
        ],
      },
    ],
    photoEntries: [],
    networkDiagramTitle: '2.1 Network Diagram',
    networkDiagramDataUrl: '',
    floorPlanTitle: '2.2 Network Floor Plan',
    floorPlanDataUrl: '',
    ipRows: [],
    additionalNotes: '',
    recommendations: '',
    customerLogoDataUrl: '',
    amwSigners: [
      { id: uid(), name: '', position: 'Network Engineer', roleLabel: 'ผู้ปฏิบัติงาน', date: '' },
      { id: uid(), name: '', position: 'IT Manager', roleLabel: 'ผู้ส่งมอบ', date: '' },
    ],
    customerSigners: [
      { id: uid(), name: '', position: '', roleLabel: 'ผู้ตรวจรับงาน', date: '' },
      { id: uid(), name: '', position: '', roleLabel: 'ผู้ตรวจรับงาน', date: '' },
    ],
  };
}

async function fileToResizedDataUrl(file: File, maxDim = 1280, lossless = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const isPng = lossless || file.type === 'image/png';
        resolve(canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.9));
      };
      img.onerror = () => resolve(String(reader.result));
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// === Inline Image Annotator Modal (Red Rect, Red Line, Yellow Label) ===
type AnnotTool = 'rect' | 'line' | 'label';
interface AnnotShape {
  tool: AnnotTool;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  text?: string;
}

function ImageAnnotatorModal({
  imageDataUrl,
  onSave,
  onClose,
}: {
  imageDataUrl: string;
  onSave: (newDataUrl: string) => void;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<AnnotTool>('rect');
  const [labelText, setLabelText] = useState('Rack Outbound');
  const [shapes, setShapes] = useState<AnnotShape[]>([]);
  const [drawing, setDrawing] = useState<AnnotShape | null>(null);

  const redraw = (list: AnnotShape[], preview: AnnotShape | null) => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const drawShape = (s: AnnotShape) => {
      ctx.save();
      if (s.tool === 'rect') {
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = Math.max(4, canvas.width * 0.006);
        ctx.strokeRect(s.x1, s.y1, s.x2 - s.x1, s.y2 - s.y1);
      } else if (s.tool === 'line') {
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = Math.max(4, canvas.width * 0.006);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      } else if (s.tool === 'label' && s.text) {
        const fontSize = Math.max(16, Math.round(canvas.width * 0.024));
        ctx.font = `bold ${fontSize}px sans-serif`;
        const padX = fontSize * 0.45;
        const padY = fontSize * 0.28;
        const tw = ctx.measureText(s.text).width;
        ctx.fillStyle = '#fde047';
        ctx.fillRect(s.x1, s.y1 - fontSize - padY, tw + padX * 2, fontSize + padY * 1.6);
        ctx.strokeStyle = '#ca8a04';
        ctx.lineWidth = 2;
        ctx.strokeRect(s.x1, s.y1 - fontSize - padY, tw + padX * 2, fontSize + padY * 1.6);
        ctx.fillStyle = '#b91c1c';
        ctx.fillText(s.text, s.x1 + padX, s.y1 - padY * 0.3);
      }
      ctx.restore();
    };

    list.forEach(drawShape);
    if (preview) drawShape(preview);
  };

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = img.width;
      canvas.height = img.height;
      redraw(shapes, drawing);
    };
    img.src = imageDataUrl;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageDataUrl]);

  useEffect(() => {
    redraw(shapes, drawing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, drawing]);

  const toCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setTool('rect')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tool === 'rect' ? 'bg-rose-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Square className="w-3.5 h-3.5" /> กรอบแดง
            </button>
            <button
              type="button"
              onClick={() => setTool('line')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tool === 'line' ? 'bg-rose-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Minus className="w-3.5 h-3.5" /> เส้นท่อแดง
            </button>
            <button
              type="button"
              onClick={() => setTool('label')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tool === 'label' ? 'bg-amber-400 text-slate-900' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Type className="w-3.5 h-3.5" /> ป้ายข้อความเหลือง
            </button>
            {tool === 'label' && (
              <input
                type="text"
                value={labelText}
                onChange={(e) => setLabelText(e.target.value)}
                placeholder="ข้อความบนป้าย..."
                className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            )}
            <button
              type="button"
              onClick={() => setShapes((prev) => prev.slice(0, -1))}
              disabled={shapes.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" /> ย้อนกลับ
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (canvasRef.current) onSave(canvasRef.current.toDataURL('image/jpeg', 0.88));
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" /> บันทึกรูป
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-slate-950 flex items-center justify-center p-4">
          <canvas
            ref={canvasRef}
            onMouseDown={(e) => {
              const pt = toCanvasCoords(e);
              if (tool === 'label') {
                setShapes((prev) => [...prev, { tool: 'label', x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, text: labelText }]);
              } else {
                setDrawing({ tool, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
              }
            }}
            onMouseMove={(e) => {
              if (!drawing) return;
              const pt = toCanvasCoords(e);
              setDrawing({ ...drawing, x2: pt.x, y2: pt.y });
            }}
            onMouseUp={() => {
              if (!drawing) return;
              setShapes((prev) => [...prev, drawing]);
              setDrawing(null);
            }}
            className="max-w-full max-h-[75vh] object-contain cursor-crosshair border border-slate-700"
          />
        </div>
      </div>
    </div>
  );
}

// === Printable A4 Letterhead Header ===
function A4Letterhead() {
  return (
    <div className="flex items-start justify-between border-b-2 border-slate-800 pb-2 mb-3">
      <div className="flex items-start gap-3">
        <img src="/amw-acceptance-logo.png" alt="AMW Logo" className="h-12 w-auto object-contain" />
        <div className="text-[10px] leading-tight text-slate-700">
          <div className="font-bold text-xs text-slate-900">AUTO MOTION WORKS CO., LTD.</div>
          <div>213 Moo 13 Liang Muang Rd</div>
          <div>Ban Ped Sub-District, Meuang Khon Kaen</div>
          <div>District Khon Kaen, Thailand, 40000.</div>
          <div>Tel: (+66)43 258 196</div>
        </div>
      </div>
      <div className="text-right font-bold text-xs text-slate-900 leading-snug pt-1">
        IT EQUIPMENTS &amp; SOFTWARE
        <br />
        ACCEPTANCE
      </div>
    </div>
  );
}

export function AcceptanceDocumentModal({
  sites,
  initialSiteId,
  editingRecord,
  readOnly = false,
  onSaved,
  onClose,
}: {
  sites: Site[];
  initialSiteId?: string;
  editingRecord?: AcceptanceDocumentRecord | null;
  readOnly?: boolean;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'cover' | 'sign' | 'print'>(readOnly ? 'print' : 'cover');
  const [siteId, setSiteId] = useState(editingRecord?.siteId || initialSiteId || sites[0]?.id || '');
  const [title, setTitle] = useState(editingRecord?.title || '');
  const [newIpCol, setNewIpCol] = useState('');
  const [documentNo, setDocumentNo] = useState(editingRecord?.documentNo || '');
  const [customerName, setCustomerName] = useState(editingRecord?.customerName || '');
  const [projectOwner, setProjectOwner] = useState(editingRecord?.projectOwner || 'Auto Motion Works Co.,Ltd.');
  const [acceptanceDate, setAcceptanceDate] = useState(editingRecord?.acceptanceDate || '');
  const [handedOverBy, setHandedOverBy] = useState(editingRecord?.handedOverBy || '');
  const [proposalRef, setProposalRef] = useState(editingRecord?.proposalRef || '');
  const [payload, setPayload] = useState<AcceptancePayload>(
    editingRecord?.payloadJson || createDefaultAcceptancePayload(),
  );

  const [saving, setSaving] = useState(false);
  const [loadingSiteAssets, setLoadingSiteAssets] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [annotatingPhotoId, setAnnotatingPhotoId] = useState<string | null>(null);

  // Auto-fill customer name from selected site when creating new
  useEffect(() => {
    if (editingRecord || !siteId) return;
    const s = sites.find((x) => x.id === siteId);
    if (s && !customerName) {
      setCustomerName(s.customerName || s.siteName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId]);

  const handleImportSiteIps = async () => {
    if (!siteId) return;
    setLoadingSiteAssets(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        site: { customerName?: string | null; siteName: string };
        devices: Array<{ id: string; name: string; model: string | null; managementIp: string | null }>;
      }>(`/documents/acceptance/site-assets/${siteId}`);
      const rows: AcceptanceIpRow[] = res.devices
        .filter((d) => d.managementIp)
        .map((d) => ({
          id: uid(),
          name: d.name,
          model: d.model || '-',
          ip: d.managementIp || '-',
        }));
      setPayload((prev) => ({ ...prev, ipRows: rows }));
      setNoticeMsg(`ดึงรายการอุปกรณ์ที่มี IP จาก Site แล้ว (${rows.length} รายการ)`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถดึงข้อมูลจาก Site ได้');
    } finally {
      setLoadingSiteAssets(false);
    }
  };

  const handleSave = async () => {
    if (!siteId) {
      setErrorMsg('กรุณาเลือก Site');
      return;
    }
    if (!title.trim()) {
      setErrorMsg('กรุณากรอกชื่อโครงการ');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const body = {
        siteId,
        title: title.trim(),
        documentNo: documentNo.trim(),
        customerName: customerName.trim(),
        projectOwner: projectOwner.trim(),
        acceptanceDate: acceptanceDate.trim(),
        handedOverBy: handedOverBy.trim(),
        proposalRef: proposalRef.trim(),
        payloadJson: payload,
      };
      if (editingRecord) {
        await apiFetch(`/documents/acceptance/${editingRecord.id}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
      } else {
        await apiFetch('/documents/acceptance', {
          method: 'POST',
          body: JSON.stringify(body),
        });
      }
      setNoticeMsg('บันทึกเอกสารตรวจรับงานแล้ว');
      onSaved();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = () => {
    setTab('print');
    setTimeout(() => {
      window.print();
    }, 250);
  };

  const annotatingPhoto = payload.photoEntries.find((p) => p.id === annotatingPhotoId);

  // Build clean per-topic A4 pages (each topic/section ends on its own page, IP list paginated at 22 rows/page)
  const buildA4Pages = (): Array<{ key: string; content: React.ReactNode }> => {
    const pages: Array<{ key: string; content: React.ReactNode }> = [];

    // Page 1: Cover & Checklist
    pages.push({
      key: 'cover',
      content: (
        <>
          <table className="w-full border-collapse border border-slate-700 text-xs mb-3">
            <tbody>
              <tr>
                <td className="border border-slate-700 bg-slate-100 font-semibold px-2.5 py-1.5 w-28">ลูกค้า</td>
                <td className="border border-slate-700 px-2.5 py-1.5">{customerName || '-'}</td>
                <td className="border border-slate-700 bg-slate-100 font-semibold px-2.5 py-1.5 w-28">เลขที่เอกสาร</td>
                <td className="border border-slate-700 px-2.5 py-1.5 w-36">{documentNo || ''}</td>
              </tr>
              <tr>
                <td className="border border-slate-700 bg-slate-100 font-semibold px-2.5 py-1.5">โครงการ</td>
                <td className="border border-slate-700 px-2.5 py-1.5">{title || '-'}</td>
                <td className="border border-slate-700 bg-slate-100 font-semibold px-2.5 py-1.5">วันที่ตรวจรับงาน</td>
                <td className="border border-slate-700 px-2.5 py-1.5">{acceptanceDate || '-'}</td>
              </tr>
              <tr>
                <td className="border border-slate-700 bg-slate-100 font-semibold px-2.5 py-1.5">เจ้าของงาน</td>
                <td className="border border-slate-700 px-2.5 py-1.5">{projectOwner || '-'}</td>
                <td className="border border-slate-700 bg-slate-100 font-semibold px-2.5 py-1.5">ผู้ส่งมอบงาน</td>
                <td className="border border-slate-700 px-2.5 py-1.5">{handedOverBy || '-'}</td>
              </tr>
              <tr>
                <td colSpan={4} className="border border-slate-700 px-2.5 py-1 font-semibold">
                  ตามเลขที่เอกสารนำเสนอ : <span className="font-normal">{proposalRef}</span>
                </td>
              </tr>
            </tbody>
          </table>

          <table className="w-full border-collapse border border-slate-700 text-xs">
            <thead>
              <tr className="bg-slate-200">
                <th rowSpan={2} className="border border-slate-700 px-2 py-2 w-12">No.</th>
                <th rowSpan={2} className="border border-slate-700 px-3 py-2">หัวข้องานติดตั้ง และ Configuration</th>
                <th colSpan={3} className="border border-slate-700 px-2 py-1.5">ผลการตรวจรับ</th>
                <th rowSpan={2} className="border border-slate-700 px-2 py-2 w-32">หมายเหตุ</th>
              </tr>
              <tr className="bg-slate-200">
                <th className="border border-slate-700 px-2 py-1 w-12">ผ่าน</th>
                <th className="border border-slate-700 px-2 py-1 w-14">ไม่ผ่าน</th>
                <th className="border border-slate-700 px-2 py-1 w-12">N/A</th>
              </tr>
            </thead>
            <tbody>
              {payload.topics.map((t) => (
                <tr key={t.id}>
                  <td className="border border-slate-700 px-2 py-2 text-center align-top font-bold">{t.no}</td>
                  <td className="border border-slate-700 px-3 py-2 align-top">
                    <div className="font-bold">{t.title}</div>
                    {t.subItems.length > 0 && (
                      <div className="mt-1 space-y-0.5">
                        <div className="underline">รายละเอียดงาน</div>
                        {t.subItems.map((s) => {
                          const depth = Math.max(0, (s.code.match(/\./g) || []).length - 1);
                          return (
                            <div key={s.id} style={{ paddingLeft: `${depth * 14}px` }}>
                              {s.code} {s.text}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </td>
                  <td className="border border-slate-700 text-center align-top py-2 font-bold">
                    {t.result === 'PASS' ? '✓' : ''}
                  </td>
                  <td className="border border-slate-700 text-center align-top py-2 font-bold">
                    {t.result === 'FAIL' ? '✓' : ''}
                  </td>
                  <td className="border border-slate-700 text-center align-top py-2 font-bold">
                    {t.result === 'NA' ? '✓' : ''}
                  </td>
                  <td className="border border-slate-700 px-2 py-2 align-top">{t.remark}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ),
    });

    const matchesSubCode = (sectionTitle: string, code: string) => {
      const t = (sectionTitle || '').trim();
      const c = (code || '').trim();
      return Boolean(c) && (t === c || t.startsWith(`${c} `));
    };

    // Per-Topic A4 Pages: ALWAYS rendered in exact payload.topics order (1 -> 2 -> 3 -> 4...)
    // Every topic generates at least 1 A4 page even before photos are uploaded; photos sorted by sub-item order.
    const IP_ROWS_PER_PAGE = 22;
    for (const topic of payload.topics) {
      const topicPhotos = payload.photoEntries
        .filter((p) => (p.topicNo || '').trim().split('.')[0] === topic.no.trim())
        .sort((a, b) => {
          const idxA = topic.subItems.findIndex((s) => matchesSubCode(a.sectionTitle, s.code));
          const idxB = topic.subItems.findIndex((s) => matchesSubCode(b.sectionTitle, s.code));
          return (idxA === -1 ? 9999 : idxA) - (idxB === -1 ? 9999 : idxB);
        });

      const isNetTopic = topic.no.trim() === '2';
      const hasIpSub = topic.subItems.some((s) => /ip/i.test(s.text));
      let ipRendered = false;
      let topicPageCount = 0;
      let pendingEmptySubs: AcceptanceSubItem[] = [];
      let pendingPhotos: AcceptancePhotoEntry[] = [];
      const usedPhotoIds = new Set<string>();

      const flushEmptySubs = () => {
        if (pendingEmptySubs.length === 0) return;
        const subsToRender = pendingEmptySubs;
        pendingEmptySubs = [];
        topicPageCount++;
        const isFirstTopicPage = topicPageCount === 1;
        pages.push({
          key: `topic-${topic.id}-empty-${subsToRender[0].id}`,
          content: (
            <table className="w-full table-fixed h-[214mm] border-collapse border border-slate-700 text-xs">
              <tbody>
                <tr>
                  <td className="border border-slate-700 px-2 py-3 w-12 text-center align-top font-bold">
                    {isFirstTopicPage ? topic.no : ''}
                  </td>
                  <td className="border border-slate-700 px-4 py-3 align-top space-y-2">
                    {isFirstTopicPage && <div className="font-bold text-xs">{topic.title}</div>}
                    {subsToRender.map((s) => {
                      const depth = Math.max(0, (s.code.match(/\./g) || []).length - 1);
                      return (
                        <div key={s.id} className="text-xs" style={{ paddingLeft: `${8 + depth * 14}px` }}>
                          {s.code} {s.text}
                        </div>
                      );
                    })}
                  </td>
                </tr>
              </tbody>
            </table>
          ),
        });
      };

      const flushPhotos = () => {
        if (pendingPhotos.length === 0) return;
        const list = pendingPhotos;
        pendingPhotos = [];
        for (let i = 0; i < list.length; i += 2) {
          const slice = list.slice(i, i + 2);
          topicPageCount++;
          const isFirstTopicPage = topicPageCount === 1;
          pages.push({
            key: `topic-${topic.id}-photo-${slice[0].id}-${i}`,
            content: (
              <table className="w-full table-fixed h-[214mm] border-collapse border border-slate-700 text-xs">
                <tbody>
                  <tr>
                    <td className="border border-slate-700 px-2 py-3 w-12 text-center align-top font-bold">
                      {isFirstTopicPage ? topic.no : ''}
                    </td>
                    <td className="border border-slate-700 px-4 py-3 align-top space-y-4">
                      {isFirstTopicPage && <div className="font-bold text-xs">{topic.title}</div>}
                      {slice.map((p) => (
                        <div key={p.id} className="space-y-2">
                          {p.sectionTitle && (
                            <div className="text-xs pl-2">{p.sectionTitle}</div>
                          )}
                          <img
                            src={p.imageDataUrl}
                            alt=""
                            className="w-full max-w-[148mm] h-[82mm] mx-auto object-contain"
                          />
                          {p.caption && (
                            <div className="text-center text-[11px] text-slate-700">{p.caption}</div>
                          )}
                        </div>
                      ))}
                    </td>
                  </tr>
                </tbody>
              </table>
            ),
          });
        }
      };

      const renderIpPages = (subHeading: string) => {
        for (let i = 0; i < payload.ipRows.length; i += IP_ROWS_PER_PAGE) {
          const slice = payload.ipRows.slice(i, i + IP_ROWS_PER_PAGE);
          topicPageCount++;
          const isFirstTopicPage = topicPageCount === 1;
          pages.push({
            key: `topic-${topic.id}-ip-${i}`,
            content: (
              <table className="w-full table-fixed h-[214mm] border-collapse border border-slate-700 text-xs">
                <tbody>
                  <tr>
                    <td className="border border-slate-700 px-2 py-3 w-12 text-center align-top font-bold">
                      {isFirstTopicPage ? topic.no : ''}
                    </td>
                    <td className="border border-slate-700 px-4 py-3 align-top space-y-2.5">
                      {isFirstTopicPage && <div className="font-bold text-sm">{topic.title}</div>}
                      <div className="text-xs pl-2">
                        {subHeading} {payload.ipRows.length > IP_ROWS_PER_PAGE ? `(${i + 1}–${i + slice.length} / ${payload.ipRows.length})` : ''}
                      </div>
                      <table className="w-full border-collapse border border-slate-700 text-xs">
                        <thead>
                          <tr className="bg-slate-200">
                            <th className="border border-slate-700 px-2 py-1.5 w-12">No</th>
                            <th className="border border-slate-700 px-2 py-1.5">Name</th>
                            <th className="border border-slate-700 px-2 py-1.5">Model</th>
                            <th className="border border-slate-700 px-2 py-1.5">IP</th>
                            {(payload.ipExtraColumns || []).map((col) => (
                              <th key={col} className="border border-slate-700 px-2 py-1.5">
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {slice.map((r, idx) => (
                            <tr key={r.id}>
                              <td className="border border-slate-700 px-2 py-1 text-center">{i + idx + 1}</td>
                              <td className="border border-slate-700 px-2 py-1">{r.name}</td>
                              <td className="border border-slate-700 px-2 py-1">{r.model}</td>
                              <td className="border border-slate-700 px-2 py-1 font-mono">{r.ip}</td>
                              {(payload.ipExtraColumns || []).map((col) => (
                                <td key={col} className="border border-slate-700 px-2 py-1">
                                  {r.extras?.[col] || ''}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                </tbody>
              </table>
            ),
          });
        }
      };

      for (const sub of topic.subItems) {
        const subPhotos = topicPhotos.filter((p) => matchesSubCode(p.sectionTitle, sub.code));
        subPhotos.forEach((p) => usedPhotoIds.add(p.id));
        const isIpSub = /ip/i.test(sub.text) || (!hasIpSub && isNetTopic && sub.code === '2.3');
        const hasSubIp = isIpSub && !ipRendered && payload.ipRows.length > 0;

        if (subPhotos.length > 0 || hasSubIp) {
          flushEmptySubs();
          if (subPhotos.length > 0) {
            pendingPhotos.push(...subPhotos);
          }
          if (hasSubIp) {
            flushPhotos();
            ipRendered = true;
            renderIpPages(`${sub.code} ${sub.text}`.trim());
          }
        } else {
          flushPhotos();
          pendingEmptySubs.push(sub);
        }
      }

      const orphanPhotos = topicPhotos.filter((p) => !usedPhotoIds.has(p.id));
      if (orphanPhotos.length > 0) {
        flushEmptySubs();
        pendingPhotos.push(...orphanPhotos);
      }

      flushEmptySubs();
      flushPhotos();

      // Legacy standalone Network Diagram / Floor Plan fields if set on Topic 2
      if (isNetTopic && payload.networkDiagramDataUrl) {
        topicPageCount++;
        const isFirstTopicPage = topicPageCount === 1;
        pages.push({
          key: `topic-${topic.id}-net-diagram`,
          content: (
            <table className="w-full table-fixed h-[214mm] border-collapse border border-slate-700 text-xs">
              <tbody>
                <tr>
                  <td className="border border-slate-700 px-2 py-3 w-12 text-center align-top font-bold">
                    {isFirstTopicPage ? topic.no : ''}
                  </td>
                  <td className="border border-slate-700 px-4 py-3 align-top space-y-3">
                    {isFirstTopicPage && <div className="font-bold text-sm">{topic.title}</div>}
                    <div className="text-xs pl-2">{payload.networkDiagramTitle || '2.1 Network Diagram'}</div>
                    <img src={payload.networkDiagramDataUrl} alt="" className="max-h-[185mm] mx-auto object-contain" />
                  </td>
                </tr>
              </tbody>
            </table>
          ),
        });
      }
      if (isNetTopic && payload.floorPlanDataUrl) {
        topicPageCount++;
        const isFirstTopicPage = topicPageCount === 1;
        pages.push({
          key: `topic-${topic.id}-net-floorplan`,
          content: (
            <table className="w-full table-fixed h-[214mm] border-collapse border border-slate-700 text-xs">
              <tbody>
                <tr>
                  <td className="border border-slate-700 px-2 py-3 w-12 text-center align-top font-bold">
                    {isFirstTopicPage ? topic.no : ''}
                  </td>
                  <td className="border border-slate-700 px-4 py-3 align-top space-y-3">
                    {isFirstTopicPage && <div className="font-bold text-sm">{topic.title}</div>}
                    <div className="text-xs pl-2">{payload.floorPlanTitle || '2.2 Network Floor Plan'}</div>
                    <img src={payload.floorPlanDataUrl} alt="" className="max-h-[185mm] mx-auto object-contain" />
                  </td>
                </tr>
              </tbody>
            </table>
          ),
        });
      }

      if (isNetTopic && !ipRendered && payload.ipRows.length > 0) {
        renderIpPages('2.3 IP Address List');
      }

      // 4) If topic has 0 sub-items and no photos/IP rows yet, STILL generate its dedicated A4 page
      if (topicPageCount === 0) {
        pages.push({
          key: `topic-${topic.id}-empty`,
          content: (
            <table className="w-full table-fixed h-[214mm] border-collapse border border-slate-700 text-xs">
              <tbody>
                <tr>
                  <td className="border border-slate-700 px-2 py-3 w-12 text-center align-top font-bold">{topic.no}</td>
                  <td className="border border-slate-700 px-4 py-3 align-top space-y-2">
                    <div className="font-bold text-xs">{topic.title}</div>
                  </td>
                </tr>
              </tbody>
            </table>
          ),
        });
      }
    }

    // Final Page: Sign-off
    pages.push({
      key: 'signoff',
      content: (
        <div className="space-y-5">
          <table className="w-full border-collapse border border-slate-700 text-xs">
            <thead>
              <tr className="bg-slate-200">
                <th className="border border-slate-700 px-3 py-1.5 w-1/2">บันทึกผลการตรวจรับเพิ่มเติม</th>
                <th className="border border-slate-700 px-3 py-1.5 w-1/2">ข้อแนะนำ</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-slate-700 px-3 py-3 h-28 align-top whitespace-pre-wrap">
                  {payload.additionalNotes}
                </td>
                <td className="border border-slate-700 px-3 py-3 h-28 align-top whitespace-pre-wrap">
                  {payload.recommendations}
                </td>
              </tr>
            </tbody>
          </table>

          <div className="border border-slate-700">
            <div className="border-b border-slate-700 bg-slate-100 px-3 py-1.5 flex items-center gap-2 font-bold">
              <img src="/amw-acceptance-logo.png" alt="AMW" className="h-5 w-auto" />
              <span>บริษัท ออโต้โมชั่นเวิร์ค จำกัด</span>
            </div>
            <div
              className="grid divide-x divide-slate-700"
              style={{ gridTemplateColumns: `repeat(${Math.max(1, payload.amwSigners.length)}, minmax(0, 1fr))` }}
            >
              {payload.amwSigners.map((sig) => (
                <div key={sig.id} className="p-3 text-center space-y-1">
                  <div className="relative h-14 flex items-end justify-center pb-0.5">
                    {sig.signatureDataUrl && (
                      <img
                        src={sig.signatureDataUrl}
                        alt="sig"
                        className="absolute bottom-1.5 left-1/2 -translate-x-1/2 ml-3 max-h-12 max-w-[34mm] object-contain mix-blend-multiply contrast-125 pointer-events-none"
                      />
                    )}
                    <span className={sig.signatureDataUrl ? 'text-slate-700' : 'text-slate-400'}>
                      ลงชื่อ: ....................................
                    </span>
                  </div>
                  <div>({sig.name || '....................................'})</div>
                  <div>ตำแหน่ง {sig.position || '........................'}</div>
                  <div>{sig.roleLabel}</div>
                  <div>วันที่: {sig.date || acceptanceDate || '......./......./.......'}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="border border-slate-700">
            <div className="border-b border-slate-700 bg-slate-100 px-3 py-1.5 flex items-center gap-2 font-bold">
              {payload.customerLogoDataUrl && (
                <img src={payload.customerLogoDataUrl} alt="Customer" className="h-5 w-auto" />
              )}
              <span>{customerName || 'บริษัทผู้ตรวจรับงาน'}</span>
            </div>
            <div
              className="grid divide-x divide-slate-700"
              style={{ gridTemplateColumns: `repeat(${Math.max(1, payload.customerSigners.length)}, minmax(0, 1fr))` }}
            >
              {payload.customerSigners.map((sig) => (
                <div key={sig.id} className="p-3 text-center space-y-1">
                  <div className="relative h-14 flex items-end justify-center pb-0.5">
                    {sig.signatureDataUrl && (
                      <img
                        src={sig.signatureDataUrl}
                        alt="sig"
                        className="absolute bottom-1.5 left-1/2 -translate-x-1/2 ml-3 max-h-12 max-w-[34mm] object-contain mix-blend-multiply contrast-125 pointer-events-none"
                      />
                    )}
                    <span className={sig.signatureDataUrl ? 'text-slate-700' : 'text-slate-400'}>
                      ลงชื่อ: ....................................
                    </span>
                  </div>
                  <div>({sig.name || '....................................'})</div>
                  <div>ตำแหน่ง {sig.position || '........................'}</div>
                  <div>{sig.roleLabel}</div>
                  <div>วันที่: {sig.date || '......./......./.......'}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ),
    });

    return pages;
  };

  const a4Pages = buildA4Pages();

  const renderA4Sheets = (forPrint = false) =>
    a4Pages.map((pg, idx) => (
      <div
        key={pg.key}
        className={
          forPrint
            ? 'a4-sheet bg-white text-slate-900 text-xs leading-relaxed flex flex-col justify-between'
            : 'mx-auto w-full max-w-[210mm] min-h-[280mm] bg-white text-slate-900 p-6 sm:p-8 rounded-xl shadow-lg border border-slate-200 text-xs leading-relaxed flex flex-col justify-between'
        }
      >
        <div className="px-[1px]">
          <A4Letterhead />
          {pg.content}
        </div>
        <div className="text-right text-[11px] text-slate-600 pt-4">
          หน้า {idx + 1} จาก {a4Pages.length}
        </div>
      </div>
    ));

  return (
    <>
      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 10mm 12mm;
          }
          body > *:not(#acceptance-print-portal) {
            display: none !important;
          }
          #acceptance-print-portal {
            display: block !important;
            width: 100% !important;
            background: #ffffff !important;
          }
          .a4-sheet {
            page-break-after: always;
            break-after: page;
            min-height: 274mm;
            box-sizing: border-box;
          }
          .a4-sheet:last-child {
            page-break-after: auto;
            break-after: auto;
          }
        }
      `}</style>

      <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
        <div className="w-full max-w-6xl h-[92vh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
          {/* Top Bar */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <FilePlus2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {readOnly
                    ? t('docs.accViewTitle')
                    : editingRecord
                      ? t('docs.accEditTitle')
                      : t('docs.accCreateTitle')}
                </h3>
                <p className="text-[11px] text-slate-500">
                  IT EQUIPMENTS &amp; SOFTWARE ACCEPTANCE • แก้ไขหัวข้อ / แนบรูปวาดกรอบ / ดึง IP จาก Site / ปริ้น A4 ส่งลูกค้า
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                {t('docs.accPrintBtn')}
              </button>
              {!readOnly && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  {saving ? t('docs.accSavingBtn') : t('docs.accSaveBtn')}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Sub Tabs */}
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1.5 bg-slate-50 dark:bg-slate-950/40 print:hidden">
            {readOnly ? (
              <div className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0f2942] text-white">
                {t('docs.accTabPrintOnly')}
              </div>
            ) : (
              (
                [
                  ['cover', t('docs.accTabCover')],
                  ['sign', t('docs.accTabSign')],
                  ['print', t('docs.accTabPrint')],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                    tab === k
                      ? 'bg-[#0f2942] text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))
            )}
          </div>

          {(errorMsg || noticeMsg) && (
            <div className="px-4 pt-2 print:hidden">
              {errorMsg && (
                <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-xs">
                  {errorMsg}
                </div>
              )}
              {noticeMsg && (
                <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs">
                  {noticeMsg}
                </div>
              )}
            </div>
          )}

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* TAB 1: COVER & TOPICS */}
            {tab === 'cover' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">Site โครงการ *</span>
                    <select
                      value={siteId}
                      onChange={(e) => setSiteId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>
                          [{s.siteCode}] {s.siteName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">ลูกค้า</span>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="เช่น บริษัท บุญถาวร จำกัด"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">เลขที่เอกสาร</span>
                    <input
                      type="text"
                      value={documentNo}
                      onChange={(e) => setDocumentNo(e.target.value)}
                      placeholder="เช่น ACC-2026-001"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="space-y-1 md:col-span-2">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">โครงการ *</span>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="เช่น SV2600011 : ปรับปรุงระบบ RGV WiFi บุญถาวร"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">วันที่ตรวจรับงาน</span>
                    <input
                      type="text"
                      value={acceptanceDate}
                      onChange={(e) => setAcceptanceDate(e.target.value)}
                      placeholder="เช่น 21/12/2569"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">เจ้าของงาน</span>
                    <input
                      type="text"
                      value={projectOwner}
                      onChange={(e) => setProjectOwner(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">ผู้ส่งมอบงาน</span>
                    <input
                      type="text"
                      value={handedOverBy}
                      onChange={(e) => setHandedOverBy(e.target.value)}
                      placeholder="เช่น คุณประพัทธ์ ว่องไว"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">ตามเลขที่เอกสารนำเสนอ</span>
                    <input
                      type="text"
                      value={proposalRef}
                      onChange={(e) => setProposalRef(e.target.value)}
                      placeholder="เช่น QT-..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                </div>

                {/* Topics Builder */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">หัวข้องานติดตั้ง และ Configuration</h4>
                    <button
                      type="button"
                      onClick={() =>
                        setPayload((prev) => ({
                          ...prev,
                          topics: [
                            ...prev.topics,
                            {
                              id: uid(),
                              no: String(prev.topics.length + 1),
                              title: 'หัวข้องานใหม่',
                              result: 'PASS',
                              remark: '',
                              subItems: [{ id: uid(), code: `${prev.topics.length + 1}.1`, text: 'รายละเอียดงานย่อย' }],
                            },
                          ],
                        }))
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> เพิ่มหัวข้อหลัก
                    </button>
                  </div>

                  {payload.topics.map((topic, tIdx) => (
                    <div
                      key={topic.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/30"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={topic.no}
                          onChange={(e) => {
                            const v = e.target.value;
                            setPayload((prev) => ({
                              ...prev,
                              topics: prev.topics.map((x) => (x.id === topic.id ? { ...x, no: v } : x)),
                            }));
                          }}
                          className="w-14 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-center"
                        />
                        <input
                          type="text"
                          value={topic.title}
                          onChange={(e) => {
                            const v = e.target.value;
                            setPayload((prev) => ({
                              ...prev,
                              topics: prev.topics.map((x) => (x.id === topic.id ? { ...x, title: v } : x)),
                            }));
                          }}
                          className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                        />
                        <select
                          value={topic.result}
                          onChange={(e) => {
                            const v = e.target.value as AcceptanceResult;
                            setPayload((prev) => ({
                              ...prev,
                              topics: prev.topics.map((x) => (x.id === topic.id ? { ...x, result: v } : x)),
                            }));
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                        >
                          <option value="PASS">ผ่าน</option>
                          <option value="FAIL">ไม่ผ่าน</option>
                          <option value="NA">N/A</option>
                        </select>
                        <input
                          type="text"
                          value={topic.remark}
                          onChange={(e) => {
                            const v = e.target.value;
                            setPayload((prev) => ({
                              ...prev,
                              topics: prev.topics.map((x) => (x.id === topic.id ? { ...x, remark: v } : x)),
                            }));
                          }}
                          placeholder="หมายเหตุ..."
                          className="w-40 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setPayload((prev) => ({
                              ...prev,
                              topics: prev.topics.filter((_, idx) => idx !== tIdx),
                            }))
                          }
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          title="ลบหัวข้อนี้"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="pl-6 space-y-2">
                        {topic.subItems.map((sub, sIdx) => {
                          const subCodeTrim = sub.code.trim();
                          const subDepth = Math.max(0, (subCodeTrim.match(/\./g) || []).length - 1);
                          const subPhotos = payload.photoEntries.filter(
                            (p) =>
                              p.topicNo === topic.no &&
                              (p.sectionTitle.trim() === subCodeTrim || p.sectionTitle.trim().startsWith(`${subCodeTrim} `)),
                          );
                          const isIpSub = sub.code === '2.3' || /ip/i.test(sub.text);
                          return (
                            <div
                              key={sub.id}
                              className="space-y-1.5"
                              style={{ marginLeft: `${subDepth * 24}px` }}
                              onPaste={async (e) => {
                                const items = Array.from(e.clipboardData?.items || []);
                                const imgFiles = items
                                  .filter((it) => it.type.startsWith('image/'))
                                  .map((it) => it.getAsFile())
                                  .filter((f): f is File => Boolean(f));
                                if (imgFiles.length === 0) return;
                                e.preventDefault();
                                const added: AcceptancePhotoEntry[] = [];
                                for (const f of imgFiles) {
                                  const dataUrl = await fileToResizedDataUrl(f, 1280);
                                  added.push({
                                    id: uid(),
                                    topicNo: topic.no,
                                    sectionTitle: `${sub.code} ${sub.text}`.trim(),
                                    caption: '',
                                    imageDataUrl: dataUrl,
                                  });
                                }
                                setPayload((prev) => ({ ...prev, photoEntries: [...prev.photoEntries, ...added] }));
                                setNoticeMsg(`วางรูป ${added.length} รูปเข้าหัวข้อ ${sub.code} แล้ว`);
                              }}
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={sub.code}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setPayload((prev) => ({
                                      ...prev,
                                      topics: prev.topics.map((x) =>
                                        x.id === topic.id
                                          ? { ...x, subItems: x.subItems.map((s) => (s.id === sub.id ? { ...s, code: v } : s)) }
                                          : x,
                                      ),
                                    }));
                                  }}
                                  className="w-16 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                                />
                                <input
                                  type="text"
                                  value={sub.text}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setPayload((prev) => ({
                                      ...prev,
                                      topics: prev.topics.map((x) =>
                                        x.id === topic.id
                                          ? { ...x, subItems: x.subItems.map((s) => (s.id === sub.id ? { ...s, text: v } : s)) }
                                          : x,
                                      ),
                                    }));
                                  }}
                                  className="flex-1 min-w-[180px] px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                                />
                                {isIpSub && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={loadingSiteAssets}
                                      onClick={handleImportSiteIps}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 text-[11px] font-semibold cursor-pointer shrink-0"
                                    >
                                      {loadingSiteAssets ? <Loader2 className="w-3 h-3 animate-spin" /> : <Database className="w-3 h-3" />}
                                      ดึง IP จาก Site ({payload.ipRows.length})
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPayload((prev) => ({
                                          ...prev,
                                          ipRows: [...prev.ipRows, { id: uid(), name: '', model: '', ip: '' }],
                                        }))
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-500/25 text-[11px] font-semibold cursor-pointer shrink-0"
                                    >
                                      <Plus className="w-3 h-3" /> เพิ่มอุปกรณ์/IP เอง
                                    </button>
                                  </>
                                )}
                                <label
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 text-[11px] font-semibold cursor-pointer shrink-0"
                                  title="แนบรูปเข้าข้อย่อยนี้"
                                >
                                  <ImagePlus className="w-3 h-3" /> + รูป ({subPhotos.length})
                                  <input
                                    type="file"
                                    accept="image/*"
                                    multiple
                                    className="hidden"
                                    onChange={async (e) => {
                                      const files = Array.from(e.target.files || []);
                                      e.target.value = '';
                                      const added: AcceptancePhotoEntry[] = [];
                                      for (const f of files) {
                                        const dataUrl = await fileToResizedDataUrl(f, 1280);
                                        added.push({
                                          id: uid(),
                                          topicNo: topic.no,
                                          sectionTitle: `${sub.code} ${sub.text}`.trim(),
                                          caption: '',
                                          imageDataUrl: dataUrl,
                                        });
                                      }
                                      setPayload((prev) => ({ ...prev, photoEntries: [...prev.photoEntries, ...added] }));
                                      setNoticeMsg(`เพิ่มรูป ${added.length} รูปเข้าหัวข้อ ${sub.code} แล้ว`);
                                    }}
                                  />
                                </label>
                                <span
                                  tabIndex={0}
                                  title="คลิกตรงนี้หรือในช่องข้อความของข้อย่อย แล้วกด Ctrl+V เพื่อวางรูปจาก Clipboard"
                                  className="inline-flex items-center px-2 py-1 rounded border border-dashed border-slate-300 dark:border-slate-600 text-[10px] text-slate-500 dark:text-slate-400 focus:border-sky-500 focus:text-sky-600 focus:outline-none cursor-text select-none shrink-0"
                                >
                                  คลิกแล้ว Ctrl+V วางรูป
                                </span>
                                <button
                                  type="button"
                                  title={`เพิ่มข้อย่อยใต้ ${sub.code}`}
                                  onClick={() =>
                                    setPayload((prev) => ({
                                      ...prev,
                                      topics: prev.topics.map((x) => {
                                        if (x.id !== topic.id) return x;
                                        const prefix = `${sub.code.trim()}.`;
                                        let insertAt = sIdx + 1;
                                        let maxChild = 0;
                                        for (let i = sIdx + 1; i < x.subItems.length; i++) {
                                          const c = x.subItems[i].code.trim();
                                          if (c.startsWith(prefix)) {
                                            insertAt = i + 1;
                                            const rest = c.slice(prefix.length);
                                            if (/^\d+$/.test(rest)) {
                                              maxChild = Math.max(maxChild, Number(rest));
                                            }
                                          } else {
                                            break;
                                          }
                                        }
                                        const nextSub: AcceptanceSubItem = {
                                          id: uid(),
                                          code: `${prefix}${maxChild + 1}`,
                                          text: 'รายละเอียดงานย่อย',
                                        };
                                        const nextSubs = [...x.subItems];
                                        nextSubs.splice(insertAt, 0, nextSub);
                                        return { ...x, subItems: nextSubs };
                                      }),
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 text-[11px] font-semibold cursor-pointer shrink-0"
                                >
                                  <Plus className="w-3 h-3" /> ข้อย่อย
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPayload((prev) => ({
                                      ...prev,
                                      topics: prev.topics.map((x) =>
                                        x.id === topic.id
                                          ? { ...x, subItems: x.subItems.filter((_, i) => i !== sIdx) }
                                          : x,
                                      ),
                                    }))
                                  }
                                  className="p-1 text-rose-500 hover:bg-rose-500/10 rounded cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {subPhotos.length > 0 && (
                                <div className="pl-16 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                  {subPhotos.map((sp) => (
                                    <div key={sp.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 bg-white dark:bg-slate-900 space-y-1.5">
                                      <img src={sp.imageDataUrl} alt="" className="w-full h-28 object-contain rounded bg-slate-50 dark:bg-slate-950" />
                                      <input
                                        type="text"
                                        value={sp.caption}
                                        onChange={(e) => {
                                          const v = e.target.value;
                                          setPayload((prev) => ({
                                            ...prev,
                                            photoEntries: prev.photoEntries.map((p) => (p.id === sp.id ? { ...p, caption: v } : p)),
                                          }));
                                        }}
                                        placeholder="คำอธิบายใต้ภาพ (ไม่บังคับ)"
                                        className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                                      />
                                      <div className="flex items-center justify-between text-[11px]">
                                        <button
                                          type="button"
                                          onClick={() => setAnnotatingPhotoId(sp.id)}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold cursor-pointer"
                                        >
                                          <PenTool className="w-3 h-3" /> วาดกรอบ/ป้าย
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setPayload((prev) => ({
                                              ...prev,
                                              photoEntries: prev.photoEntries.filter((p) => p.id !== sp.id),
                                            }))
                                          }
                                          className="text-rose-500 hover:underline cursor-pointer"
                                        >
                                          ลบรูป
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {isIpSub && payload.ipRows.length > 0 && (
                                <div className="mt-2 ml-4 sm:ml-16 rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 bg-white dark:bg-slate-900 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                                    <span>IP Address List ({payload.ipRows.length} รายการ)</span>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <div className="inline-flex items-center gap-1">
                                        <input
                                          type="text"
                                          value={newIpCol}
                                          onChange={(e) => setNewIpCol(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              const col = newIpCol.trim();
                                              if (!col) return;
                                              setPayload((prev) => ({
                                                ...prev,
                                                ipExtraColumns: (prev.ipExtraColumns || []).includes(col)
                                                  ? prev.ipExtraColumns
                                                  : [...(prev.ipExtraColumns || []), col],
                                              }));
                                              setNewIpCol('');
                                            }
                                          }}
                                          placeholder="หัวข้อเพิ่ม (เช่น S/N, Location)"
                                          className="w-40 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-normal"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const col = newIpCol.trim();
                                            if (!col) return;
                                            setPayload((prev) => ({
                                              ...prev,
                                              ipExtraColumns: (prev.ipExtraColumns || []).includes(col)
                                                ? prev.ipExtraColumns
                                                : [...(prev.ipExtraColumns || []), col],
                                            }));
                                            setNewIpCol('');
                                          }}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] cursor-pointer"
                                        >
                                          <Plus className="w-3 h-3" /> เพิ่มหัวข้อ
                                        </button>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPayload((prev) => ({
                                            ...prev,
                                            ipRows: [...prev.ipRows, { id: uid(), name: '', model: '', ip: '' }],
                                          }))
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[11px] cursor-pointer"
                                      >
                                        <Plus className="w-3 h-3" /> เพิ่มแถว
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setPayload((prev) => ({ ...prev, ipRows: [] }))}
                                        className="text-rose-500 text-[11px] hover:underline cursor-pointer"
                                      >
                                        ล้างตาราง IP
                                      </button>
                                    </div>
                                  </div>
                                  <div className="max-h-56 overflow-y-auto text-[11px]">
                                    <table className="w-full">
                                      <thead>
                                        <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-700">
                                          <th className="py-1 pr-2 w-8">No</th>
                                          <th className="py-1 pr-2">Name</th>
                                          <th className="py-1 pr-2">Model</th>
                                          <th className="py-1 pr-2">IP</th>
                                          {(payload.ipExtraColumns || []).map((col) => (
                                            <th key={col} className="py-1 pr-2 whitespace-nowrap">
                                              <span className="inline-flex items-center gap-1">
                                                {col}
                                                <button
                                                  type="button"
                                                  title={`ลบคอลัมน์ ${col}`}
                                                  onClick={() =>
                                                    setPayload((prev) => ({
                                                      ...prev,
                                                      ipExtraColumns: (prev.ipExtraColumns || []).filter((c) => c !== col),
                                                    }))
                                                  }
                                                  className="text-rose-500 hover:text-rose-700 cursor-pointer"
                                                >
                                                  <X className="w-3 h-3" />
                                                </button>
                                              </span>
                                            </th>
                                          ))}
                                          <th className="py-1 w-6"></th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {payload.ipRows.map((r, idx) => (
                                          <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/50">
                                            <td className="py-1 pr-2 font-mono">{idx + 1}</td>
                                            <td className="py-1 pr-1.5">
                                              <input
                                                type="text"
                                                value={r.name}
                                                placeholder="ชื่ออุปกรณ์"
                                                onChange={(e) => {
                                                  const v = e.target.value;
                                                  setPayload((prev) => ({
                                                    ...prev,
                                                    ipRows: prev.ipRows.map((x) => (x.id === r.id ? { ...x, name: v } : x)),
                                                  }));
                                                }}
                                                className="w-full px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                              />
                                            </td>
                                            <td className="py-1 pr-1.5">
                                              <input
                                                type="text"
                                                value={r.model}
                                                placeholder="รุ่น"
                                                onChange={(e) => {
                                                  const v = e.target.value;
                                                  setPayload((prev) => ({
                                                    ...prev,
                                                    ipRows: prev.ipRows.map((x) => (x.id === r.id ? { ...x, model: v } : x)),
                                                  }));
                                                }}
                                                className="w-full px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                              />
                                            </td>
                                            <td className="py-1 pr-1.5">
                                              <input
                                                type="text"
                                                value={r.ip}
                                                placeholder="172.28.x.x"
                                                onChange={(e) => {
                                                  const v = e.target.value;
                                                  setPayload((prev) => ({
                                                    ...prev,
                                                    ipRows: prev.ipRows.map((x) => (x.id === r.id ? { ...x, ip: v } : x)),
                                                  }));
                                                }}
                                                className="w-full px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                                              />
                                            </td>
                                            {(payload.ipExtraColumns || []).map((col) => (
                                              <td key={col} className="py-1 pr-1.5">
                                                <input
                                                  type="text"
                                                  value={r.extras?.[col] ?? ''}
                                                  placeholder={col}
                                                  onChange={(e) => {
                                                    const v = e.target.value;
                                                    setPayload((prev) => ({
                                                      ...prev,
                                                      ipRows: prev.ipRows.map((x) =>
                                                        x.id === r.id
                                                          ? { ...x, extras: { ...(x.extras || {}), [col]: v } }
                                                          : x,
                                                      ),
                                                    }));
                                                  }}
                                                  className="w-full px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                                />
                                              </td>
                                            ))}
                                            <td className="py-1 text-right">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setPayload((prev) => ({
                                                    ...prev,
                                                    ipRows: prev.ipRows.filter((x) => x.id !== r.id),
                                                  }))
                                                }
                                                className="text-rose-500 hover:bg-rose-500/10 rounded p-0.5 cursor-pointer"
                                              >
                                                <X className="w-3 h-3" />
                                              </button>
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() =>
                            setPayload((prev) => ({
                              ...prev,
                              topics: prev.topics.map((x) =>
                                x.id === topic.id
                                  ? {
                                      ...x,
                                      subItems: [
                                        ...x.subItems,
                                        { id: uid(), code: `${x.no}.${x.subItems.length + 1}`, text: '' },
                                      ],
                                    }
                                  : x,
                              ),
                            }))
                          }
                          className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline cursor-pointer pt-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> เพิ่มข้อย่อย
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 4: NOTES & SIGNATURES */}
            {tab === 'sign' && (
              <div className="space-y-5 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="space-y-1">
                    <span className="font-semibold">บันทึกผลการตรวจรับเพิ่มเติม</span>
                    <textarea
                      rows={3}
                      value={payload.additionalNotes}
                      onChange={(e) => setPayload((prev) => ({ ...prev, additionalNotes: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold">ข้อแนะนำ</span>
                    <textarea
                      rows={3}
                      value={payload.recommendations}
                      onChange={(e) => setPayload((prev) => ({ ...prev, recommendations: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                </div>

                {/* AMW Signers */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold">ผู้ลงนามฝั่งบริษัท ออโต้โมชั่นเวิร์ค จำกัด</span>
                    <button
                      type="button"
                      onClick={() =>
                        setPayload((prev) => ({
                          ...prev,
                          amwSigners: [...prev.amwSigners, { id: uid(), name: '', position: '', roleLabel: 'ผู้ปฏิบัติงาน', date: acceptanceDate }],
                        }))
                      }
                      className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
                    >
                      + เพิ่มผู้ลงนาม
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {payload.amwSigners.map((sig) => (
                      <div key={sig.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                        <input
                          type="text"
                          value={sig.name}
                          onChange={(e) =>
                            setPayload((prev) => ({
                              ...prev,
                              amwSigners: prev.amwSigners.map((x) => (x.id === sig.id ? { ...x, name: e.target.value } : x)),
                            }))
                          }
                          placeholder="(ชื่อ-นามสกุล)"
                          className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <input
                          type="text"
                          value={sig.position}
                          onChange={(e) =>
                            setPayload((prev) => ({
                              ...prev,
                              amwSigners: prev.amwSigners.map((x) => (x.id === sig.id ? { ...x, position: e.target.value } : x)),
                            }))
                          }
                          placeholder="ตำแหน่ง"
                          className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <input
                          type="text"
                          value={sig.roleLabel}
                          onChange={(e) =>
                            setPayload((prev) => ({
                              ...prev,
                              amwSigners: prev.amwSigners.map((x) => (x.id === sig.id ? { ...x, roleLabel: e.target.value } : x)),
                            }))
                          }
                          placeholder="ผู้ปฏิบัติงาน / ผู้ส่งมอบ"
                          className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 cursor-pointer font-semibold">
                              {sig.signatureDataUrl ? 'เปลี่ยนลายเซ็น' : 'อัปโหลดลายเซ็น'}
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  if (!f) return;
                                  const url = await fileToResizedDataUrl(f, 900, true);
                                  setPayload((prev) => ({
                                    ...prev,
                                    amwSigners: prev.amwSigners.map((x) => (x.id === sig.id ? { ...x, signatureDataUrl: url } : x)),
                                  }));
                                  setNoticeMsg(`อัปโหลดลายเซ็น "${sig.name || sig.roleLabel}" แล้ว`);
                                }}
                              />
                            </label>
                            <div className="flex items-center gap-2">
                              {sig.signatureDataUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPayload((prev) => ({
                                      ...prev,
                                      amwSigners: prev.amwSigners.map((x) => (x.id === sig.id ? { ...x, signatureDataUrl: undefined } : x)),
                                    }))
                                  }
                                  className="text-amber-600 cursor-pointer"
                                >
                                  ล้างลายเซ็น
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setPayload((prev) => ({
                                    ...prev,
                                    amwSigners: prev.amwSigners.filter((x) => x.id !== sig.id),
                                  }))
                                }
                                className="text-rose-500 cursor-pointer"
                              >
                                ลบ
                              </button>
                            </div>
                          </div>
                          {sig.signatureDataUrl && (
                            <div className="mt-1 p-1.5 rounded border border-emerald-500/30 bg-emerald-500/5 flex items-center justify-between">
                              <img src={sig.signatureDataUrl} alt="signature" className="h-9 object-contain" />
                              <span className="text-[10px] font-semibold text-emerald-600">ใส่ลายเซ็นแล้ว ✓</span>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Customer Logo & Signers */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">ผู้ลงนามฝั่งลูกค้า ({customerName || 'ลูกค้า'})</span>
                    <div className="flex items-center gap-2">
                      <label className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold cursor-pointer">
                        อัปโหลดโลโก้ลูกค้า
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (!f) return;
                            const url = await fileToResizedDataUrl(f, 400);
                            setPayload((prev) => ({ ...prev, customerLogoDataUrl: url }));
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setPayload((prev) => ({
                            ...prev,
                            customerSigners: [...prev.customerSigners, { id: uid(), name: '', position: '', roleLabel: 'ผู้ตรวจรับงาน', date: '' }],
                          }))
                        }
                        className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
                      >
                        + เพิ่มผู้ตรวจรับ
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {payload.customerSigners.map((sig) => (
                      <div key={sig.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                        <input
                          type="text"
                          value={sig.name}
                          onChange={(e) =>
                            setPayload((prev) => ({
                              ...prev,
                              customerSigners: prev.customerSigners.map((x) => (x.id === sig.id ? { ...x, name: e.target.value } : x)),
                            }))
                          }
                          placeholder="(ชื่อ-นามสกุล)"
                          className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <input
                          type="text"
                          value={sig.position}
                          onChange={(e) =>
                            setPayload((prev) => ({
                              ...prev,
                              customerSigners: prev.customerSigners.map((x) => (x.id === sig.id ? { ...x, position: e.target.value } : x)),
                            }))
                          }
                          placeholder="ตำแหน่ง"
                          className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <label className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 cursor-pointer font-semibold">
                            {sig.signatureDataUrl ? 'เปลี่ยนลายเซ็น' : 'อัปโหลดลายเซ็น'}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (!f) return;
                                const url = await fileToResizedDataUrl(f, 900, true);
                                setPayload((prev) => ({
                                  ...prev,
                                  customerSigners: prev.customerSigners.map((x) => (x.id === sig.id ? { ...x, signatureDataUrl: url } : x)),
                                }));
                                setNoticeMsg(`อัปโหลดลายเซ็นผู้ตรวจรับ "${sig.name || 'ลูกค้า'}" แล้ว`);
                              }}
                            />
                          </label>
                          <div className="flex items-center gap-2">
                            {sig.signatureDataUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPayload((prev) => ({
                                    ...prev,
                                    customerSigners: prev.customerSigners.map((x) =>
                                      x.id === sig.id ? { ...x, signatureDataUrl: undefined } : x,
                                    ),
                                  }))
                                }
                                className="text-amber-600 cursor-pointer"
                              >
                                ล้างลายเซ็น
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setPayload((prev) => ({
                                  ...prev,
                                  customerSigners: prev.customerSigners.filter((x) => x.id !== sig.id),
                                }))
                              }
                              className="text-rose-500 cursor-pointer"
                            >
                              ลบ
                            </button>
                          </div>
                        </div>
                        {sig.signatureDataUrl && (
                          <div className="mt-1 p-1.5 rounded border border-emerald-500/30 bg-emerald-500/5 flex items-center justify-between">
                            <img src={sig.signatureDataUrl} alt="signature" className="h-9 object-contain" />
                            <span className="text-[10px] font-semibold text-emerald-600">ใส่ลายเซ็นแล้ว ✓</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: A4 PRINT PREVIEW */}
            {tab === 'print' && <div className="space-y-6">{renderA4Sheets(false)}</div>}
          </div>
        </div>
      </div>

      {typeof document !== 'undefined' &&
        createPortal(
          <div id="acceptance-print-portal" className="hidden print:block">
            {renderA4Sheets(true)}
          </div>,
          document.body,
        )}

      {annotatingPhoto && (
        <ImageAnnotatorModal
          imageDataUrl={annotatingPhoto.imageDataUrl}
          onSave={(newUrl) => {
            setPayload((prev) => ({
              ...prev,
              photoEntries: prev.photoEntries.map((p) =>
                p.id === annotatingPhoto.id ? { ...p, imageDataUrl: newUrl } : p,
              ),
            }));
            setAnnotatingPhotoId(null);
          }}
          onClose={() => setAnnotatingPhotoId(null)}
        />
      )}
    </>
  );
}

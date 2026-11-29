import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  Aperture, ArrowDownToLine, ArrowRight, BadgeCheck, BookOpen, Check, ChevronDown, ChevronRight,
  CircleHelp, Contrast, Crop, FileImage, FilePlus2, FileText, Files, Grid2X2, HardDrive, Image as ImageIcon,
  Layers, LayoutDashboard, LockKeyhole, Menu, Moon, MoreHorizontal, Plus, Printer, RotateCcw, RotateCw, ScanLine,
  Settings2, ShieldCheck, Sparkles, Sun, Upload, WandSparkles, X,
} from "lucide-react";
import { cropToAspect, detectDocumentCrop, downloadDataUrl, fileToDataUrl, loadImage, removeFlatBackground, renderImage, rotateImage, type Crop as CropRegion } from "./lib/image";
import { getPhotoSheetLayout, type PhotoPaper } from "./lib/photo-layout";
import type { DesktopPrinter } from "./types/desktop";

type View = "Dashboard" | "Document Auto Crop" | "Passport Photo Maker" | "ID Card Crop" | "PDF Tools" | "Image Tools" | "Print Center" | "Recent Projects" | "Settings" | "Help & Support";
type StudioFile = { id: string; name: string; image: string; originalImage?: string; source: "image" | "pdf" };
type PhotoSize = "35 × 45 mm" | "2 × 2 in" | "Custom";
type FaceDetectorResult = { boundingBox: { x: number; y: number; width: number; height: number } };
type FaceDetectorInstance = { detect(source: CanvasImageSource): Promise<FaceDetectorResult[]> };
type InstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const navigation: { name: View; icon: typeof LayoutDashboard; group?: string }[] = [
  { name: "Dashboard", icon: LayoutDashboard },
  { name: "Document Auto Crop", icon: ScanLine },
  { name: "Passport Photo Maker", icon: Aperture },
  { name: "ID Card Crop", icon: Crop },
  { name: "PDF Tools", icon: Files, group: "TOOLS" },
  { name: "Image Tools", icon: FileImage },
  { name: "Print Center", icon: Printer, group: "WORKSPACE" },
  { name: "Recent Projects", icon: Layers },
];

const titleDescriptions: Record<View, string> = {
  Dashboard: "Your local workspace for documents, photos and print jobs.",
  "Document Auto Crop": "Clean up document scans and export print-ready files.",
  "Passport Photo Maker": "Prepare studio-quality ID photos and A4 photo sheets.",
  "ID Card Crop": "Crop identity cards and arrange Aadhaar sides together.",
  "PDF Tools": "Convert, merge and split PDFs — right in your browser.",
  "Image Tools": "Resize and convert images without sending them anywhere.",
  "Print Center": "Review your pages before opening the system print dialog.",
  "Recent Projects": "Pick up where you left off in this browser session.",
  Settings: "Choose how Document & Print Studio works for you.",
  "Help & Support": "A few useful notes for getting the best results.",
};

const idFor = (file: File, index: number) => `${file.name}-${file.lastModified}-${index}`;

function App() {
  const [view, setView] = useState<View>("Dashboard");
  const [files, setFiles] = useState<StudioFile[]>([]);
  const [photo, setPhoto] = useState<StudioFile | null>(null);
  const [photoCutout, setPhotoCutout] = useState<string | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [appInstalled, setAppInstalled] = useState(false);
  const [crop, setCrop] = useState<CropRegion>({ x: 0, y: 0, width: 100, height: 100 });
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [grayscale, setGrayscale] = useState(false);
  const [pageSize, setPageSize] = useState("A4");
  const [photoSize, setPhotoSize] = useState<PhotoSize>("35 × 45 mm");
  const [photoCount, setPhotoCount] = useState(8);
  const [photoPaper, setPhotoPaper] = useState<PhotoPaper>("A4");
  const [photoBackground, setPhotoBackground] = useState("#ffffff");
  const [customWidth, setCustomWidth] = useState(35);
  const [customHeight, setCustomHeight] = useState(45);
  const [copies, setCopies] = useState(1);
  const [printOrientation, setPrintOrientation] = useState("Portrait");
  const [printColor, setPrintColor] = useState("Color");
  const [printPaper, setPrintPaper] = useState("A4");
  const [toolFiles, setToolFiles] = useState<File[]>([]);
  const [toolAction, setToolAction] = useState("Image to PDF");
  const uploadRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const toolRef = useRef<HTMLInputElement>(null);
  const selectedFile = files[0];
  const showMessage = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(""), 4200);
  };

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setAppInstalled(standalone || Boolean(window.studioDesktop));
    const onInstallAvailable = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setAppInstalled(true);
      setInstallHelpOpen(false);
      showMessage("Document & Print Studio is installed.");
    };
    window.addEventListener("beforeinstallprompt", onInstallAvailable);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstallAvailable);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const installApp = async () => {
    if (!installPrompt) {
      setInstallHelpOpen(true);
      return;
    }
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallPrompt(null);
      if (choice.outcome === "accepted") showMessage("Follow the browser prompt to finish installation.");
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "The browser could not start installation.");
    }
  };

  const ingest = async (incoming: FileList | File[], destination: "document" | "photo" | "tool") => {
    const all = Array.from(incoming);
    if (!all.length) return;
    const limit = 20 * 1024 * 1024;
    const accepted = all.filter((file) => {
      const valid = file.type === "application/pdf" || ["image/jpeg", "image/png", "image/webp"].includes(file.type);
      if (!valid) showMessage(`${file.name}: choose a JPG, PNG, WebP or PDF file.`);
      else if (file.size > limit) showMessage(`${file.name}: files must be smaller than 20 MB.`);
      return valid && file.size <= limit;
    });
    if (!accepted.length) return;
    setIsLoading(true);
    try {
      if (destination === "tool") {
        setToolFiles(accepted);
        return;
      }
      if (destination === "photo") {
        const file = accepted.find((item) => item.type.startsWith("image/"));
        if (!file) throw new Error("Choose an image file for the photo maker.");
        const image = await fileToDataUrl(file);
        const created = { id: idFor(file, 0), name: file.name, image, originalImage: image, source: "image" as const };
        setPhoto(created);
        setPhotoCutout(null);
        setCrop(await cropToAspect(image, 35 / 45));
        setView("Passport Photo Maker");
        return;
      }
      const added: StudioFile[] = [];
      const { renderPdfPages } = accepted.some((file) => file.type === "application/pdf")
        ? await import("./lib/pdf-render")
        : { renderPdfPages: async () => [] };
      for (const [index, file] of accepted.entries()) {
        if (file.type === "application/pdf") {
          const pages = await renderPdfPages(file);
          pages.forEach((image, pageIndex) => added.push({
            id: `${idFor(file, index)}-page-${pageIndex + 1}`,
            name: `${file.name} · page ${pageIndex + 1}`,
            image,
            originalImage: image,
            source: "pdf",
          }));
        } else {
          const image = await fileToDataUrl(file);
          added.push({ id: idFor(file, index), name: file.name, image, originalImage: image, source: "image" });
        }
      }
      if (added.length) {
        setFiles((existing) => [...existing, ...added]);
        setCrop({ x: 0, y: 0, width: 100, height: 100 });
        if (view === "Dashboard") setView("Document Auto Crop");
      }
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "The file could not be processed.");
    } finally {
      setIsLoading(false);
    }
  };

  const onFileChange = (destination: "document" | "photo" | "tool") => (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) void ingest(event.target.files, destination);
    event.target.value = "";
  };

  const autoCrop = async () => {
    if (!selectedFile) return showMessage("Upload a document image first.");
    setIsLoading(true);
    try {
      setCrop(await detectDocumentCrop(selectedFile.image));
      showMessage("Document edges detected. Adjust the crop if needed.");
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Automatic crop failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const rotateSelected = async (direction: "left" | "right") => {
    if (!selectedFile) return showMessage("Upload a document image first.");
    setIsLoading(true);
    try {
      const image = await rotateImage(selectedFile.image, direction);
      setFiles((current) => current.map((item) => item.id === selectedFile.id ? { ...item, image } : item));
      setCrop({ x: 0, y: 0, width: 100, height: 100 });
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Could not rotate this page.");
    } finally {
      setIsLoading(false);
    }
  };

  const resetSelected = () => {
    const originalImage = selectedFile?.originalImage;
    if (!selectedFile || !originalImage) return showMessage("This page has no original image to restore.");
    setFiles((current) => current.map((item) => item.id === selectedFile.id ? { ...item, image: originalImage } : item));
    setCrop({ x: 0, y: 0, width: 100, height: 100 });
  };

  const removePhotoBackground = async () => {
    if (!photo) return showMessage("Upload a photo first.");
    if (photoCutout) {
      setPhotoCutout(null);
      return;
    }
    setIsLoading(true);
    try {
      setPhotoCutout(await removeFlatBackground(photo.image));
      showMessage("Flat background removed. Review the edges before exporting.");
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Could not remove the background.");
    } finally {
      setIsLoading(false);
    }
  };

  const centerPhotoCrop = async () => {
    if (!photo) return showMessage("Upload a photo first.");
    const ratio = photoSize === "2 × 2 in" ? 1 : photoSize === "Custom" ? customWidth / customHeight : 35 / 45;
    try {
      setCrop(await cropToAspect(photoCutout ?? photo.image, ratio));
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Could not center the photo crop.");
    }
  };

  const detectPhotoFace = async () => {
    if (!photo) return showMessage("Upload a photo first.");
    const detectorConstructor = (window as Window & { FaceDetector?: new () => FaceDetectorInstance }).FaceDetector;
    if (!detectorConstructor) return showMessage("Automatic face detection is unavailable in this browser. Use manual face positioning.");
    setIsLoading(true);
    try {
      const image = await loadImage(photo.image);
      const detected = await new detectorConstructor().detect(image);
      if (!detected.length) throw new Error("No face was detected. Use the manual positioning controls.");
      const face = detected[0].boundingBox;
      const ratio = photoSize === "2 × 2 in" ? 1 : photoSize === "Custom" ? customWidth / customHeight : 35 / 45;
      const cropWidth = Math.min(image.naturalWidth, face.width * 2.8);
      const cropHeight = Math.min(image.naturalHeight, cropWidth / ratio);
      const x = Math.max(0, Math.min(image.naturalWidth - cropWidth, face.x + face.width / 2 - cropWidth / 2));
      const y = Math.max(0, Math.min(image.naturalHeight - cropHeight, face.y - face.height * 0.45));
      setCrop({ x: x / image.naturalWidth * 100, y: y / image.naturalHeight * 100, width: cropWidth / image.naturalWidth * 100, height: cropHeight / image.naturalHeight * 100 });
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Face detection failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const exportEditedImage = async (type: "image/jpeg" | "image/png" = "image/jpeg") => {
    if (!selectedFile) return showMessage("Upload a document image first.");
    setIsLoading(true);
    try {
      const result = await renderImage(selectedFile.image, crop, { brightness, contrast, grayscale }, type);
      downloadDataUrl(result, `${selectedFile.name.replace(/\.[^.]+$/, "")}-processed.${type === "image/png" ? "png" : "jpg"}`);
      showMessage("Processed image downloaded.");
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Could not export this image.");
    } finally {
      setIsLoading(false);
    }
  };

  const exportDocumentsPdf = async () => {
    if (!files.length) return showMessage("Add at least one document before exporting.");
    setIsLoading(true);
    try {
      const { downloadPdf, imagesToPdf } = await import("./lib/pdf");
      const rendered = await Promise.all(files.map((item, index) => renderImage(
        item.image, index === 0 ? crop : { x: 0, y: 0, width: 100, height: 100 },
        { brightness: index === 0 ? brightness : 100, contrast: index === 0 ? contrast : 100, grayscale },
        "image/jpeg",
      )));
      downloadPdf(await imagesToPdf(rendered, pageSize as "A4" | "A5" | "Letter" | "Legal"), "scanned-documents.pdf");
      showMessage("Scanned PDF downloaded.");
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Could not create the PDF.");
    } finally {
      setIsLoading(false);
    }
  };

  const makePhotoSheet = async () => {
    if (!photo) return showMessage("Upload a photo first.");
    setIsLoading(true);
    try {
      const { createPhotoSheet, downloadPdf } = await import("./lib/pdf");
      const size = photoSize === "2 × 2 in" ? { width: 50.8, height: 50.8 } : photoSize === "Custom" ? { width: customWidth, height: customHeight } : { width: 35, height: 45 };
      const finalCrop = await cropToAspect(photoCutout ?? photo.image, size.width / size.height, crop);
      const outputSize = { width: Math.round(size.width / 25.4 * 300), height: Math.round(size.height / 25.4 * 300) };
      const processed = await renderImage(photoCutout ?? photo.image, finalCrop, { brightness, contrast, background: photoBackground }, "image/jpeg", outputSize);
      const paperFilename = photoPaper === "4 × 6 in" ? "4x6-in" : photoPaper.toLowerCase();
      const paperLabel = photoPaper === "4 × 6 in" ? "4×6 inch" : photoPaper;
      downloadPdf(await createPhotoSheet(processed, photoCount, size, photoPaper), `passport-photo-sheet-${paperFilename}.pdf`);
      showMessage(`${paperLabel} passport photo sheet downloaded.`);
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Could not create the photo sheet.");
    } finally {
      setIsLoading(false);
    }
  };

  const arrangeIdCards = async (front?: string, back?: string) => {
    if (!front && !back) return showMessage("Add at least one card side first.");
    setIsLoading(true);
    try {
      const { createIdCardArrangement, downloadPdf } = await import("./lib/pdf");
      downloadPdf(await createIdCardArrangement(front, back), "id-card-front-back-a4.pdf");
      showMessage("Your A4 card arrangement is ready.");
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Could not arrange the ID card images.");
    } finally {
      setIsLoading(false);
    }
  };

  const runTool = async () => {
    if (!toolFiles.length) return showMessage("Choose one or more files first.");
    setIsLoading(true);
    try {
      if (toolAction === "Merge PDFs") {
        const { downloadPdf, mergePdfFiles } = await import("./lib/pdf");
        const pdfs = toolFiles.filter((file) => file.type === "application/pdf");
        if (pdfs.length < 2) throw new Error("Choose at least two PDF files to merge.");
        downloadPdf(await mergePdfFiles(pdfs), "merged-documents.pdf");
      } else if (toolAction === "Split PDF") {
        const { downloadPdf, splitPdf } = await import("./lib/pdf");
        const pdf = toolFiles.find((file) => file.type === "application/pdf");
        if (!pdf) throw new Error("Choose a PDF file to split.");
        downloadPdf(await splitPdf(pdf), `${pdf.name.replace(/\.pdf$/i, "")}-page-1.pdf`);
      } else if (toolAction === "PDF to Images") {
        const { renderPdfPages } = await import("./lib/pdf-render");
        const pdf = toolFiles.find((file) => file.type === "application/pdf");
        if (!pdf) throw new Error("Choose a PDF file to convert.");
        const pages = await renderPdfPages(pdf);
        pages.forEach((page, index) => downloadDataUrl(page, `${pdf.name.replace(/\.pdf$/i, "")}-page-${index + 1}.jpg`));
      } else {
        const images = toolFiles.filter((file) => file.type.startsWith("image/"));
        if (toolAction !== "Image to PDF" && images.length !== 1) throw new Error("Choose one image for this image tool.");
        if (toolAction === "Image to PDF") {
          const { downloadPdf, imagesToPdf } = await import("./lib/pdf");
          if (!images.length) throw new Error("Choose at least one image.");
          const data = await Promise.all(images.map(fileToDataUrl));
          downloadPdf(await imagesToPdf(data), "images.pdf");
        } else {
          const source = await fileToDataUrl(images[0]);
          const image = await loadImage(source);
          const canvas = document.createElement("canvas");
          const ratio = Math.min(1, 2000 / Math.max(image.naturalWidth, image.naturalHeight));
          canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Image processing is unavailable.");
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          const type = toolAction === "PNG to JPG" || toolAction === "Compress Image" ? "image/jpeg" : "image/png";
          downloadDataUrl(canvas.toDataURL(type, 0.88), `${images[0].name.replace(/\.[^.]+$/, "")}.${type === "image/png" ? "png" : "jpg"}`);
        }
      }
      showMessage("Your file is ready to download.");
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "This operation could not be completed.");
    } finally {
      setIsLoading(false);
    }
  };

  const printNow = () => {
    const available = [...files, ...(photo ? [photo] : [])];
    const selection = available.filter((item) => selectedForPrint.includes(item.id));
    const printable = selection.length ? selection : available;
    if (!printable.length) return showMessage("Add a document or photo before printing.");
    const printWindow = window.open("", "_blank");
    if (!printWindow) return showMessage("Allow pop-ups for this site to open the print preview.");
    printWindow.opener = null;
    const images = printable.flatMap((item) => Array.from({ length: Math.max(1, Math.min(20, copies)) }, () => `<img src="${item.image}" alt="${escapeHtml(item.name)}">`)).join("");
    printWindow.document.write(`<!doctype html><html><head><title>Print preview</title><style>@page{size:${printPaper} ${printOrientation.toLowerCase()};margin:10mm}body{margin:0;font:14px Arial;color:#111}.sheet{display:grid;grid-template-columns:${printOrientation === "Landscape" ? "1fr 1fr" : "1fr"};gap:8mm}img{display:block;max-width:100%;max-height:270mm;object-fit:contain;filter:${printColor === "Black & white" ? "grayscale(1)" : "none"};break-inside:avoid}@media print{body{padding:0}}</style></head><body><main class="sheet">${images}</main><script>window.onload=()=>window.print()</script></body></html>`);
    printWindow.document.close();
  };
  const [selectedForPrint, setSelectedForPrint] = useState<string[]>([]);

  const changeView = (next: View) => {
    setView(next);
    setSidebarOpen(false);
    setMessage("");
  };
  const activeInfo = useMemo(() => titleDescriptions[view], [view]);

  return (
    <div className={`app-shell ${theme === "dark" ? "theme-dark" : ""}`}>
      {sidebarOpen && <button className="mobile-backdrop" onClick={() => setSidebarOpen(false)} aria-label="Close navigation" />}
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-icon"><ScanLine size={21} strokeWidth={2.2} /></div>
          <div className="brand-copy"><strong>paper<span>desk</span></strong><small>DOCUMENT &amp; PRINT STUDIO</small></div>
          <button className="icon-button mobile-close" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>
        <div className="workspace-switch"><div className="workspace-avatar">S</div><div><b>Studio workspace</b><small>Personal · Local only</small></div><ChevronDown size={15} /></div>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map(({ name, icon: Icon, group }, index) => (
            <div key={name}>
              {group && <div className="nav-group">{group}</div>}
              {!group && index === 0 && <div className="nav-group">MENU</div>}
              <button className={`nav-link ${view === name ? "active" : ""}`} onClick={() => changeView(name)}>
                <Icon size={17} strokeWidth={1.9} /><span>{name}</span>{name === "Recent Projects" && files.length > 0 && <small className="nav-count">{files.length}</small>}
              </button>
            </div>
          ))}
          <div className="nav-group bottom-group">PREFERENCES</div>
          <button className={`nav-link ${view === "Settings" ? "active" : ""}`} onClick={() => changeView("Settings")}><Settings2 size={17} /><span>Settings</span></button>
          <button className={`nav-link ${view === "Help & Support" ? "active" : ""}`} onClick={() => changeView("Help & Support")}><CircleHelp size={17} /><span>Help &amp; Support</span></button>
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-card"><div className="privacy-icon"><ShieldCheck size={16} /></div><div><b>Your files stay yours</b><p>Everything is processed on this device.</p></div><LockKeyhole size={14} className="privacy-lock" /></div>
          <div className="profile-row"><div className="profile-avatar">VS</div><div><b>Studio operator</b><small>Free workspace</small></div><MoreHorizontal size={19} /></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="top-left">
            <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={19} /></button>
            <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><b>{view}</b></div>
          </div>
          <div className="top-actions">
            <span className="local-badge"><span /> Local processing</span>
            {!appInstalled && <button className="button button-outline install-app-button" onClick={() => void installApp()}><ArrowDownToLine size={14} /><span>Install app</span></button>}
            <button className="icon-button theme-button" onClick={() => setTheme(theme === "light" ? "dark" : "light")} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}>
              {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
            </button>
            <div className="top-avatar">VS</div>
          </div>
        </header>
        <div className="content-wrap">
          <div className="page-heading">
            <div><div className="eyebrow">YOUR CREATIVE WORKSPACE</div><h1>{view}</h1><p>{activeInfo}</p></div>
            <div className="heading-actions"><button className="button button-outline" onClick={() => changeView("Help & Support")}><BookOpen size={16} /> Quick guide</button><button className="button button-primary" onClick={() => uploadRef.current?.click()}><Plus size={17} /> New document</button></div>
          </div>
          {message && <div className="toast" role="status"><BadgeCheck size={17} />{message}<button aria-label="Dismiss" onClick={() => setMessage("")}><X size={15} /></button></div>}
          {isLoading && <div className="loading-bar"><span /></div>}

          {view === "Dashboard" && <Dashboard files={files} photo={photo} onNavigate={changeView} onUpload={() => uploadRef.current?.click()} onPhoto={() => photoRef.current?.click()} />}
          {view === "Document Auto Crop" && <DocumentEditor
            files={files} selected={selectedFile} crop={crop} brightness={brightness} contrast={contrast} grayscale={grayscale}
            pageSize={pageSize} busy={isLoading} onUpload={() => uploadRef.current?.click()} onAutoCrop={() => void autoCrop()}
            onFiles={(picked) => void ingest(picked, "document")} onRotate={(direction) => void rotateSelected(direction)} onReset={resetSelected}
            onCrop={setCrop} onBrightness={setBrightness} onContrast={setContrast} onGrayscale={() => setGrayscale(!grayscale)}
            onPageSize={setPageSize} onExportImage={() => void exportEditedImage()} onExportPdf={() => void exportDocumentsPdf()}
            onSelect={(item) => { setFiles((current) => [item, ...current.filter((file) => file.id !== item.id)]); setCrop({ x: 0, y: 0, width: 100, height: 100 }); }}
            onRemove={(id) => setFiles((current) => current.filter((item) => item.id !== id))}
          />}
          {view === "Passport Photo Maker" && <PhotoMaker photo={photo} cutout={photoCutout} crop={crop} brightness={brightness} contrast={contrast} photoSize={photoSize} count={photoCount} paper={photoPaper}
            background={photoBackground} customWidth={customWidth} customHeight={customHeight} onUpload={() => photoRef.current?.click()}
            onFiles={(picked) => void ingest(picked, "photo")} onRemoveBackground={() => void removePhotoBackground()} onDetectFace={() => void detectPhotoFace()}
            onCrop={setCrop} onBrightness={setBrightness} onContrast={setContrast}
            onPhotoSize={(size) => {
              setPhotoSize(size);
              if (!photo) return;
              const dimensions = size === "2 × 2 in" ? { width: 1, height: 1 } : size === "Custom" ? { width: customWidth, height: customHeight } : { width: 35, height: 45 };
              void cropToAspect(photoCutout ?? photo.image, dimensions.width / dimensions.height, crop)
                .then(setCrop)
                .catch((error: unknown) => showMessage(error instanceof Error ? error.message : "Could not adjust the photo crop."));
            }}
            onCount={setPhotoCount} onPaper={setPhotoPaper} onCenterCrop={() => void centerPhotoCrop()}
            onBackground={setPhotoBackground} onCustomWidth={setCustomWidth} onCustomHeight={setCustomHeight} onMakeSheet={() => void makePhotoSheet()}
            onDownload={async () => {
              if (!photo) return showMessage("Upload a photo first.");
              try {
                const size = photoSize === "2 × 2 in" ? { width: 50.8, height: 50.8 } : photoSize === "Custom" ? { width: customWidth, height: customHeight } : { width: 35, height: 45 };
                const finalCrop = await cropToAspect(photoCutout ?? photo.image, size.width / size.height, crop);
                const outputSize = { width: Math.round(size.width / 25.4 * 300), height: Math.round(size.height / 25.4 * 300) };
                downloadDataUrl(await renderImage(photoCutout ?? photo.image, finalCrop, { brightness, contrast, background: photoBackground }, "image/jpeg", outputSize), "passport-photo.jpg");
                showMessage("Passport photo downloaded.");
              }
              catch (error) { showMessage(error instanceof Error ? error.message : "Could not export the photo."); }
            }}
          />}
          {view === "ID Card Crop" && <IdCardPage photo={photo} files={files} onUpload={() => photoRef.current?.click()} onDocumentUpload={() => uploadRef.current?.click()}
            onArrange={(front, back) => void arrangeIdCards(front, back)} onCrop={(item) => { setPhoto(item); setPhotoCutout(null); setCrop({ x: 0, y: 0, width: 100, height: 100 }); changeView("Passport Photo Maker"); }} />}
          {view === "PDF Tools" && <ToolsPage type="pdf" action={toolAction} files={toolFiles} busy={isLoading} inputRef={toolRef} onAction={setToolAction} onFiles={(picked) => void ingest(picked, "tool")} onRun={() => void runTool()} />}
          {view === "Image Tools" && <ToolsPage type="image" action={toolAction} files={toolFiles} busy={isLoading} inputRef={toolRef} onAction={setToolAction} onFiles={(picked) => void ingest(picked, "tool")} onRun={() => void runTool()} />}
          {view === "Print Center" && <PrintCenter files={files} selected={selectedForPrint} onSelected={setSelectedForPrint} photo={photo} copies={copies} onCopies={setCopies}
            orientation={printOrientation} onOrientation={setPrintOrientation} color={printColor} onColor={setPrintColor}
            paper={printPaper} onPaper={setPrintPaper} onPrint={printNow} />}
          {view === "Recent Projects" && <RecentProjects files={files} photo={photo} onOpen={(item) => { setFiles((current) => [item, ...current.filter((file) => file.id !== item.id)]); setView("Document Auto Crop"); }} onNavigate={changeView} />}
          {view === "Settings" && <SettingsPage theme={theme} onTheme={setTheme} />}
          {view === "Help & Support" && <HelpPage />}
        </div>
        <footer className="footer"><span>© 2026 Paperdesk Studio</span><span className="footer-status"><span /> All processing happens on your device</span><button onClick={() => changeView("Help & Support")}>Privacy &amp; help</button></footer>
      </main>
      <input ref={uploadRef} className="hidden-input" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple onChange={onFileChange("document")} />
      <input ref={photoRef} className="hidden-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={onFileChange("photo")} />
      <input ref={toolRef} className="hidden-input" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple onChange={onFileChange("tool")} />
      {installHelpOpen && <div className="install-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setInstallHelpOpen(false); }}>
        <section className="install-dialog" role="dialog" aria-modal="true" aria-labelledby="install-dialog-title">
          <button className="icon-button install-dialog-close" aria-label="Close install instructions" onClick={() => setInstallHelpOpen(false)}><X size={17} /></button>
          <div className="install-dialog-icon"><ArrowDownToLine size={22} /></div>
          <h2 id="install-dialog-title">Install Document &amp; Print Studio</h2>
          <p>First open the published website over HTTPS. This project is not publicly hosted yet.</p>
          <ol>
            <li>In <b>Chrome or Edge</b>, open the website and select <b>Install app</b> in the address bar, or use <b>Menu → Apps → Install this site as an app</b>.</li>
            <li>On mobile, open the browser menu and choose <b>Add to Home screen</b>.</li>
          </ol>
          <button className="button button-primary full-button" onClick={() => setInstallHelpOpen(false)}>Got it</button>
        </section>
      </div>}
    </div>
  );
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

function Dashboard({ files, photo, onNavigate, onUpload, onPhoto }: { files: StudioFile[]; photo: StudioFile | null; onNavigate: (view: View) => void; onUpload: () => void; onPhoto: () => void }) {
  const actions: { title: string; copy: string; icon: typeof ScanLine; color: string; action: () => void }[] = [
    { title: "Scan a document", copy: "Auto crop, enhance & export", icon: ScanLine, color: "blue", action: onUpload },
    { title: "Passport photo", copy: "Create a print-ready photo sheet", icon: Aperture, color: "violet", action: onPhoto },
    { title: "Convert to PDF", copy: "Combine images into one PDF", icon: FileText, color: "green", action: () => onNavigate("PDF Tools") },
    { title: "Print documents", copy: "Preview and print your files", icon: Printer, color: "orange", action: () => onNavigate("Print Center") },
  ];
  return <div className="dashboard-content">
    <section className="welcome-banner"><div className="welcome-copy"><div className="welcome-pill"><Sparkles size={13} /> YOUR STUDIO, READY</div><h2>Good work starts<br />with a <span>clear page.</span></h2><p>Scan, prepare and print your documents — all in one private workspace.</p><button className="button button-light" onClick={onUpload}><Upload size={16} /> Upload a document <ArrowRight size={16} /></button></div><div className="welcome-art" aria-hidden="true"><div className="art-glow" /><div className="art-sheet back-sheet" /><div className="art-sheet front-sheet"><span /><i /><i /><i /><b>paper<br />ready.</b></div><div className="art-spark spark-one">✦</div><div className="art-spark spark-two">✳</div><div className="art-tag"><ScanLine size={14} /> Smart scan</div></div></section>
    <section className="stats-grid">
      <StatCard label="Documents scanned" value={String(files.length).padStart(2, "0")} note={files.length ? "In this session" : "Ready for your first scan"} icon={FileText} tone="blue" />
      <StatCard label="Photo projects" value={photo ? "01" : "00"} note={photo ? "Passport photo loaded" : "Create your first photo"} icon={Aperture} tone="violet" />
      <StatCard label="Pages processed" value={String(files.length).padStart(2, "0")} note="Across all documents" icon={Files} tone="green" />
      <StatCard label="Printer access" value="Browser" note="Choose a printer when printing" icon={Printer} tone="orange" />
    </section>
    <div className="dashboard-columns">
      <section className="panel quick-panel"><div className="section-title"><div><h3>Quick actions</h3><p>Get started with a popular tool</p></div><button className="text-button" onClick={() => onNavigate("PDF Tools")}>All tools <ArrowRight size={14} /></button></div><div className="quick-grid">{actions.map(({ title, copy, icon: Icon, color, action }) => <button className="quick-action" key={title} onClick={action}><span className={`quick-icon ${color}`}><Icon size={19} /></span><span><b>{title}</b><small>{copy}</small></span><ChevronRight size={16} className="quick-chevron" /></button>)}</div></section>
      <section className="panel recent-panel"><div className="section-title"><div><h3>Recent documents</h3><p>Your latest work in this session</p></div><button className="text-button" onClick={() => onNavigate("Recent Projects")}>View all <ArrowRight size={14} /></button></div>
        {files.length ? <div className="recent-list">{files.slice(0, 4).map((item) => <div className="recent-row" key={item.id}><div className="file-thumb"><img src={item.image} alt="" /></div><div className="recent-meta"><b>{item.name}</b><small>{item.source === "pdf" ? "PDF page" : "Image"} · Recently added</small></div><span className="file-type">{item.source === "pdf" ? "PDF" : "IMG"}</span><button className="icon-button subtle" onClick={() => onNavigate("Document Auto Crop")} aria-label={`Open ${item.name}`}><ChevronRight size={17} /></button></div>)}</div> : <div className="empty-recent"><div className="empty-icon"><FilePlus2 size={22} /></div><b>No documents yet</b><span>Uploaded files will appear here.</span><button className="text-button" onClick={onUpload}>Add your first document <ArrowRight size={14} /></button></div>}
      </section>
    </div>
    <div className="bottom-hints"><div className="hint-item"><span className="hint-icon"><ShieldCheck size={17} /></span><div><b>Private by design</b><small>Your files never leave this browser.</small></div><ChevronRight size={15} /></div><div className="hint-item"><span className="hint-icon purple"><WandSparkles size={17} /></span><div><b>Pro-quality results</b><small>Fine-tune every crop before export.</small></div><ChevronRight size={15} /></div><div className="hint-item"><span className="hint-icon amber"><Printer size={17} /></span><div><b>Print with confidence</b><small>Preview pages before they reach paper.</small></div><ChevronRight size={15} /></div></div>
  </div>;
}

function StatCard({ label, value, note, icon: Icon, tone, status }: { label: string; value: string; note: string; icon: typeof ScanLine; tone: string; status?: boolean }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><span className={`stat-icon ${tone}`}><Icon size={17} /></span></div><div className="stat-value">{status && <span className="ready-dot" />}{value}</div><div className="stat-note">{note}</div></div>;
}

function Dropzone({ onFiles, accept = "image/jpeg,image/png,image/webp,application/pdf", multiple = true, title = "Drop files here to get started", caption = "or click to browse from your device" }: { onFiles: (files: FileList | File[]) => void; accept?: string; multiple?: boolean; title?: string; caption?: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const handleDrop = (event: DragEvent<HTMLDivElement>) => { event.preventDefault(); setDragging(false); if (event.dataTransfer.files.length) onFiles(event.dataTransfer.files); };
  return <div className={`dropzone ${dragging ? "dragging" : ""}`} onClick={() => inputRef.current?.click()} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={handleDrop} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") inputRef.current?.click(); }}>
    <div className="drop-icon"><Upload size={22} /></div><b>{title}</b><span>{caption}</span><small>JPG, PNG, WebP{accept.includes("application/pdf") ? " and PDF" : ""} · Max 20 MB</small>
    <button className="button button-primary" type="button" onClick={(event) => { event.stopPropagation(); inputRef.current?.click(); }}><Upload size={15} /> Choose files</button>
    <input ref={inputRef} type="file" accept={accept} multiple={multiple} onChange={(event) => { if (event.target.files) onFiles(event.target.files); event.target.value = ""; }} />
  </div>;
}

function DocumentEditor({ files, selected, crop, brightness, contrast, grayscale, pageSize, busy, onUpload, onFiles, onRotate, onReset, onAutoCrop, onCrop, onBrightness, onContrast, onGrayscale, onPageSize, onExportImage, onExportPdf, onSelect, onRemove }: {
  files: StudioFile[]; selected?: StudioFile; crop: CropRegion; brightness: number; contrast: number; grayscale: boolean; pageSize: string; busy: boolean;
  onUpload: () => void; onFiles: (files: FileList | File[]) => void; onRotate: (direction: "left" | "right") => void; onReset: () => void; onAutoCrop: () => void; onCrop: (crop: CropRegion) => void; onBrightness: (value: number) => void; onContrast: (value: number) => void;
  onGrayscale: () => void; onPageSize: (value: string) => void; onExportImage: () => void; onExportPdf: () => void;
  onSelect: (item: StudioFile) => void; onRemove: (id: string) => void;
}) {
  const setPart = (key: keyof CropRegion, value: number) => {
    const updated = { ...crop, [key]: value };
    if (key === "x") updated.width = Math.min(updated.width, 100 - updated.x);
    if (key === "y") updated.height = Math.min(updated.height, 100 - updated.y);
    if (key === "width") updated.x = Math.min(updated.x, 100 - updated.width);
    if (key === "height") updated.y = Math.min(updated.y, 100 - updated.height);
    onCrop(updated);
  };
  return <div className="editor-layout">
    <div className="editor-main">
      {selected ? <div className="panel preview-panel">
        <div className="panel-head"><div><h3>Document preview</h3><p>Adjust the crop area, then export your scan.</p></div><div className="preview-head-actions"><span className="file-pill"><FileImage size={13} /> {selected.name}</span><button className="icon-button" onClick={onUpload} aria-label="Add more pages"><Plus size={18} /></button></div></div>
        <div className="document-canvas-wrap"><div className={`document-canvas ${grayscale ? "is-grayscale" : ""}`}>
          <img src={selected.image} alt={`Preview of ${selected.name}`} style={{ filter: `brightness(${brightness}%) contrast(${contrast}%)` }} />
          <div className="crop-selection" style={{ left: `${crop.x}%`, top: `${crop.y}%`, width: `${crop.width}%`, height: `${crop.height}%` }}><span className="crop-label"><Crop size={12} /> Crop area</span></div>
          <div className="crop-corner corner-tl" /><div className="crop-corner corner-tr" /><div className="crop-corner corner-bl" /><div className="crop-corner corner-br" />
        </div></div>
        <div className="preview-toolbar"><span><span className="mini-green-dot" /> Original file preserved</span><div className="preview-toolbar-actions"><button className="icon-button" title="Rotate left" aria-label="Rotate left" onClick={() => onRotate("left")}><RotateCcw size={15} /></button><button className="icon-button" title="Rotate right" aria-label="Rotate right" onClick={() => onRotate("right")}><RotateCw size={15} /></button><button className="text-button" onClick={onReset}>Reset</button><button className="text-button" onClick={onAutoCrop}><WandSparkles size={14} /> Auto-detect edges</button></div></div>
        <div className="crop-controls">
          <CropSlider label="Left" value={crop.x} min={0} max={Math.max(0, 100 - crop.width)} onChange={(value) => setPart("x", value)} />
          <CropSlider label="Top" value={crop.y} min={0} max={Math.max(0, 100 - crop.height)} onChange={(value) => setPart("y", value)} />
          <CropSlider label="Width" value={crop.width} min={10} max={100 - crop.x} onChange={(value) => setPart("width", value)} />
          <CropSlider label="Height" value={crop.height} min={10} max={100 - crop.y} onChange={(value) => setPart("height", value)} />
        </div>
      </div> : <Dropzone onFiles={onFiles} />}
      {files.length > 0 && <div className="panel pages-panel"><div className="section-title compact"><div><h3>Pages in this scan</h3><p>{files.length} {files.length === 1 ? "page" : "pages"} ready</p></div><button className="text-button" onClick={onUpload}><Plus size={14} /> Add pages</button></div><div className="page-thumbnails">{files.map((item, index) => <div className={`page-thumb ${selected?.id === item.id ? "selected" : ""}`} key={item.id}><button className="page-thumb-image" onClick={() => onSelect(item)}><img src={item.image} alt={item.name} /><span>{String(index + 1).padStart(2, "0")}</span></button><button className="remove-page" aria-label={`Remove ${item.name}`} onClick={() => onRemove(item.id)}><X size={12} /></button><small>{item.name.length > 18 ? `${item.name.slice(0, 16)}…` : item.name}</small></div>)}</div></div>}
    </div>
    <aside className="panel control-panel">
      <div className="section-title compact"><div><h3>Scan settings</h3><p>Fine-tune your document</p></div><Settings2 size={17} className="muted-icon" /></div>
      <button className="button button-primary full-button" onClick={onAutoCrop} disabled={!selected || busy}><WandSparkles size={16} /> Auto-crop document</button>
      <div className="control-divider" />
      <div className="control-group"><div className="control-label"><span>Brightness</span><b>{brightness}%</b></div><input type="range" min="60" max="150" value={brightness} onChange={(event) => onBrightness(Number(event.target.value))} /></div>
      <div className="control-group"><div className="control-label"><span>Contrast</span><b>{contrast}%</b></div><input type="range" min="60" max="160" value={contrast} onChange={(event) => onContrast(Number(event.target.value))} /></div>
      <button className={`toggle-row ${grayscale ? "toggle-enabled" : ""}`} onClick={onGrayscale}><span className="toggle-icon"><Contrast size={15} /></span><span><b>Black &amp; white</b><small>Clean monochrome scan</small></span><i className="switch"><em /></i></button>
      <div className="control-group select-control"><label htmlFor="document-size">Page size</label><select id="document-size" value={pageSize} onChange={(event) => onPageSize(event.target.value)}><option>A4</option><option>A5</option><option>Letter</option><option>Legal</option></select></div>
      <div className="export-box"><div><b>Ready to export?</b><small>Choose a format for your scan.</small></div><button className="export-row" onClick={onExportPdf}><span className="export-icon pdf">PDF</span><span><b>Save as PDF</b><small>{files.length || 1} page · {pageSize}</small></span><ArrowDownToLine size={16} /></button><button className="export-row" onClick={onExportImage}><span className="export-icon jpg">JPG</span><span><b>Save as JPG</b><small>High-quality image</small></span><ArrowDownToLine size={16} /></button></div>
      <p className="privacy-note"><LockKeyhole size={13} /> Processed locally. Your original stays unchanged.</p>
    </aside>
  </div>;
}

function CropSlider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return <label className="crop-slider"><span>{label}</span><input aria-label={`Crop ${label.toLowerCase()}`} type="range" min={min} max={max} value={value} onChange={(event) => onChange(Number(event.target.value))} /><b>{Math.round(value)}%</b></label>;
}

function PhotoMaker({ photo, cutout, crop, brightness, contrast, photoSize, count, paper, background, customWidth, customHeight, onUpload, onFiles, onCrop, onBrightness, onContrast, onPhotoSize, onCount, onPaper, onBackground, onCustomWidth, onCustomHeight, onMakeSheet, onDownload, onRemoveBackground, onDetectFace, onCenterCrop }: {
  photo: StudioFile | null; cutout: string | null; crop: CropRegion; brightness: number; contrast: number; photoSize: PhotoSize; count: number; paper: PhotoPaper; background: string; customWidth: number; customHeight: number;
  onUpload: () => void; onFiles: (files: FileList | File[]) => void; onCrop: (crop: CropRegion) => void; onBrightness: (value: number) => void; onContrast: (value: number) => void; onPhotoSize: (value: PhotoSize) => void;
  onCount: (value: number) => void; onPaper: (paper: PhotoPaper) => void; onBackground: (value: string) => void; onCustomWidth: (value: number) => void; onCustomHeight: (value: number) => void;
  onMakeSheet: () => void; onDownload: () => void; onRemoveBackground: () => void; onDetectFace: () => void; onCenterCrop: () => void;
}) {
  const photoDimensions = photoSize === "2 × 2 in" ? { width: 50.8, height: 50.8 }
    : photoSize === "Custom" ? { width: customWidth, height: customHeight } : { width: 35, height: 45 };
  const layout = getPhotoSheetLayout(count, photoDimensions, paper);
  const paperPreview = paper === "4 × 6 in" ? { width: 101.6, height: 152.4 }
    : paper === "A5" ? { width: 148, height: 210 }
      : paper === "Letter" ? { width: 215.9, height: 279.4 } : { width: 210, height: 297 };
  return <div className="photo-maker-grid">
    <div className="panel photo-preview-panel"><div className="panel-head"><div><h3>Photo preview</h3><p>Position and size your photo before printing.</p></div>{photo && <span className="file-pill"><Check size={13} /> Photo loaded</span>}</div>
      {photo ? <><div className="photo-stage"><div className="photo-frame" style={{ backgroundColor: background, aspectRatio: `${photoSize === "2 × 2 in" ? 1 : photoSize === "Custom" ? customWidth / customHeight : 35 / 45}` }}><img src={cutout ?? photo.image} alt="Passport photo source preview" style={{ width: `${10000 / crop.width}%`, height: `${10000 / crop.height}%`, left: `${-crop.x / crop.width * 100}%`, top: `${-crop.y / crop.height * 100}%`, filter: `brightness(${brightness}%) contrast(${contrast}%)` }} /><div className="face-guides"><span /><i /><b>FACE POSITION</b></div></div><div className="photo-stage-copy"><b>{photoSize === "2 × 2 in" ? "2 × 2 inches" : photoSize === "Custom" ? `${customWidth} × ${customHeight} mm` : "35 × 45 mm"}</b><small>Set for print-ready output</small><span className="status-chip"><span /> Ready to print</span></div></div>
        <div className="photo-adjust"><CropSlider label="Horizontal position" value={crop.x} min={0} max={100 - crop.width} onChange={(x) => onCrop({ ...crop, x })} /><CropSlider label="Vertical position" value={crop.y} min={0} max={100 - crop.height} onChange={(y) => onCrop({ ...crop, y })} /><button className="text-button" onClick={onDetectFace}><ScanLine size={14} /> Try face detection</button><button className="text-button" onClick={onCenterCrop}><WandSparkles size={14} /> Center photo crop</button><button className="text-button" onClick={onRemoveBackground}><Sparkles size={14} /> {cutout ? "Restore background" : "Remove flat background"}</button></div>
      </> : <Dropzone onFiles={onFiles} accept="image/jpeg,image/png,image/webp" multiple={false} title="Upload a portrait photo" caption="Choose a clear, front-facing photo" />}
      <div className="photo-upload-foot"><span><ShieldCheck size={14} /> Your original photo is never changed.</span><button className="button button-outline" onClick={onUpload}><Upload size={15} /> {photo ? "Change photo" : "Choose photo"}</button></div>
    </div>
    <div className="photo-settings">
      <div className="panel settings-panel"><div className="section-title compact"><div><h3>Photo settings</h3><p>Set your print dimensions</p></div><Settings2 size={17} className="muted-icon" /></div>
        <label className="field-label">Photo size</label><div className="size-options"><button className={photoSize === "35 × 45 mm" ? "size-option selected" : "size-option"} onClick={() => onPhotoSize("35 × 45 mm")}><b>35 × 45 mm</b><small>3.5 × 4.5 cm · India passport</small></button><button className={photoSize === "2 × 2 in" ? "size-option selected" : "size-option"} onClick={() => onPhotoSize("2 × 2 in")}><b>2 × 2 inches</b><small>Visa standard</small></button></div>
        <div className="field-label-row"><label className="field-label">Custom dimensions</label><span>millimetres</span></div><div className="dimension-row"><NumberField label="Width" value={customWidth} onChange={onCustomWidth} /><span>×</span><NumberField label="Height" value={customHeight} onChange={onCustomHeight} /></div>
        <label className="field-label">Background colour</label><div className="color-options">{[["#ffffff", "White"], ["#bfe3ff", "Blue"], ["#ffd7dc", "Red"]].map(([color, name]) => <button key={color} className={`color-choice ${background === color ? "chosen" : ""}`} onClick={() => onBackground(color)}><i style={{ background: color }} />{name}</button>)}<label className="color-custom"><input type="color" value={background} onChange={(event) => onBackground(event.target.value)} />Custom</label></div>
        <div className="control-group photo-slider"><div className="control-label"><span>Brightness</span><b>{brightness}%</b></div><input type="range" min="60" max="145" value={brightness} onChange={(event) => onBrightness(Number(event.target.value))} /></div><div className="control-group photo-slider"><div className="control-label"><span>Contrast</span><b>{contrast}%</b></div><input type="range" min="60" max="150" value={contrast} onChange={(event) => onContrast(Number(event.target.value))} /></div>
      </div>
      <div className="panel print-sheet-panel">
        <div className="section-title compact"><div><h3>Photo sheet layout</h3><p>300 DPI · automatic spacing · cutting guides</p></div><span className="quality-tag"><Check size={12} /> Print-ready</span></div>
        <label className="field-label" htmlFor="photo-paper">Paper size</label>
        <select id="photo-paper" className="paper-select" value={paper} onChange={(event) => onPaper(event.target.value as PhotoPaper)}>
          <option value="A4">A4 · 210 × 297 mm</option><option value="4 × 6 in">4 × 6 in · 101.6 × 152.4 mm</option><option value="A5">A5 · 148 × 210 mm</option><option value="Letter">Letter · 8.5 × 11 in</option>
        </select>
        <div className="sheet-layout">
          <div className={`mini-a4 ${paper === "4 × 6 in" ? "mini-photo-4x6" : ""}`} style={{ aspectRatio: `${paperPreview.width} / ${paperPreview.height}` }}>
            {Array.from({ length: Math.min(count, 24) }, (_, index) => <span key={index} style={{ backgroundColor: background }} />)}
          </div>
          <div className="sheet-count"><b>{count} <span>copies</span></b><small>{layout.columns > 0 ? `${layout.columns} across · ${Math.ceil(count / layout.columns)} rows · up to ${layout.capacity} per sheet` : "Photo is wider than selected paper"}</small></div>
        </div>
        <div className="copy-presets">{[4, 6, 8, 12, 16, 24].map((number) => <button key={number} className={count === number ? "copy-preset selected" : "copy-preset"} onClick={() => onCount(number)}>{number}</button>)}</div>
        <label className="copy-count-field"><span>Custom number of copies</span><input aria-label="Custom number of copies" type="number" min="1" max="100" value={count} onChange={(event) => onCount(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} /></label>
        {count > layout.capacity && <div className="layout-warning"><CircleHelp size={14} />{count} photos do not fit on one {paper} sheet. Choose fewer copies or a larger paper size.</div>}
        <button className="button button-primary full-button" onClick={onMakeSheet} disabled={!photo || count > layout.capacity}><Printer size={16} /> Create {paper} photo sheet</button>
        <button className="text-button center-link" onClick={onDownload} disabled={!photo}><ArrowDownToLine size={14} /> Download single photo</button>
      </div>
    </div>
    <div className="privacy-banner"><LockKeyhole size={15} /><span><b>Private &amp; local.</b> Flat-background removal is a lightweight edge-colour estimate. Review hair and clothing edges before printing; this is not a studio segmentation model.</span></div>
  </div>;
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <label className="number-field"><span>{label}</span><input type="number" min="1" max="150" value={value} onChange={(event) => onChange(Math.max(1, Math.min(150, Number(event.target.value))))} /></label>;
}

function IdCardPage({ photo, files, onUpload, onDocumentUpload, onArrange, onCrop }: { photo: StudioFile | null; files: StudioFile[]; onUpload: () => void; onDocumentUpload: () => void; onArrange: (front?: string, back?: string) => void; onCrop: (item: StudioFile) => void }) {
  const [front, setFront] = useState<StudioFile | null>(null);
  const [back, setBack] = useState<StudioFile | null>(null);
  const [cardType, setCardType] = useState("Aadhaar card");
  const [status, setStatus] = useState("");
  const available = files.length ? files : photo ? [photo] : [];
  useEffect(() => {
    if (!front && files.length) setFront(files[0]);
    if (!back && files.length > 1) setBack(files[1]);
  }, [files, front, back]);
  const assignCard = (side: "front" | "back") => {
    if (available.length) {
      if (side === "front") setFront(available[0]);
      else setBack(available[1] ?? available[0]);
    } else onDocumentUpload();
  };
  return <div className="id-card-page">
    <div className="panel id-intro"><div className="id-intro-icon"><Crop size={22} /></div><div><h3>Card crop workspace</h3><p>Upload a card photo, crop the edges and prepare front-and-back scans together.</p></div><select value={cardType} onChange={(event) => setCardType(event.target.value)}><option>Aadhaar card</option><option>PAN card</option><option>Voter ID</option><option>Custom document</option></select></div>
    <div className="id-card-grid">{[{ label: "Front side", item: front, setItem: setFront }, { label: "Back side", item: back, setItem: setBack }].map(({ label, item, setItem }) => {
      const card = item;
      return <div className="panel id-side" key={label}><div className="section-title compact"><div><h3>{label}</h3><p>{card ? card.name : "Add a clear card image"}</p></div><span className={card ? "side-status ready" : "side-status"}>{card ? "Added" : "Empty"}</span></div>
        {card ? <div className="id-card-image"><img src={card.image} alt={label} /><button className="button button-light id-crop-button" onClick={() => onCrop(card)}><Crop size={14} /> Adjust crop</button></div> : <div className="id-empty"><div><FileImage size={22} /></div><b>No image added</b><button className="button button-outline" onClick={() => assignCard(label === "Front side" ? "front" : "back")}><Plus size={15} /> Add {label.toLowerCase()}</button></div>}
        {available.length > 1 && <select className="side-select" aria-label={`Choose ${label} image`} value={card?.id ?? ""} onChange={(event) => { const picked = available.find((entry) => entry.id === event.target.value); if (picked) setItem(picked); }}><option value="">Select an uploaded page</option>{available.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select>}
      </div>;
    })}</div>
    <div className="panel id-actions"><div><b>Arrange {cardType} sides on one page</b><small>Download an A4 sheet with aligned sides and labels.</small></div><button className="button button-outline" onClick={onDocumentUpload}><Upload size={15} /> Upload images</button><button className="button button-primary" onClick={() => { if (!front && !back) { setStatus("Add at least one card side first."); return; } setStatus(""); onArrange(front?.image, back?.image); }}><Grid2X2 size={16} /> Arrange &amp; download PDF</button></div>
    {status && <div className="inline-notice"><BadgeCheck size={15} />{status}</div>}
    <div className="id-tool-links"><button onClick={onUpload}><Aperture size={15} /> Use passport photo maker</button><span>Common Indian documents: Aadhaar · PAN · Voter ID</span></div>
  </div>;
}

function ToolsPage({ type, action, files, busy, inputRef, onAction, onFiles, onRun }: {
  type: "pdf" | "image"; action: string; files: File[]; busy: boolean; inputRef: React.RefObject<HTMLInputElement | null>;
  onAction: (action: string) => void; onFiles: (files: FileList | File[]) => void; onRun: () => void;
}) {
  const options = type === "pdf"
    ? ["Image to PDF", "PDF to Images", "Merge PDFs", "Split PDF"]
    : ["JPG to PNG", "PNG to JPG", "Resize Image", "Compress Image"];
  const titles: Record<string, string> = {
    "Image to PDF": "Images to one PDF", "PDF to Images": "PDF pages to images", "Merge PDFs": "Merge PDF files", "Split PDF": "Split a PDF",
    "JPG to PNG": "Convert JPG to PNG", "PNG to JPG": "Convert PNG to JPG", "Resize Image": "Resize an image", "Compress Image": "Compress an image",
  };
  const descriptions: Record<string, string> = {
    "Image to PDF": "Turn one or more images into a clean, print-ready PDF.", "PDF to Images": "Export every page of a PDF as a high-quality JPG.",
    "Merge PDFs": "Combine multiple PDF files into one document, in selection order.", "Split PDF": "Export the first page of a PDF as a separate document.",
    "JPG to PNG": "Convert an image to a crisp PNG file.", "PNG to JPG": "Convert an image to a compact JPEG file.", "Resize Image": "Resize large images to a maximum 2000 px on the longest side.", "Compress Image": "Create a smaller JPEG copy of an image.",
  };
  return <div className="tools-layout"><section className="panel tools-main"><div className="section-title"><div><h3>{type === "pdf" ? "PDF workspace" : "Image workspace"}</h3><p>Choose an operation and add your local files.</p></div><span className="local-tool-tag"><LockKeyhole size={13} /> Private processing</span></div>
    <div className="tool-tabs">{options.map((option) => <button key={option} className={action === option ? "tool-tab active" : "tool-tab"} onClick={() => onAction(option)}>{option}</button>)}</div>
    <div className="tool-selected"><div className="tool-selected-icon">{type === "pdf" ? <Files size={21} /> : <ImageIcon size={21} />}</div><div><h2>{titles[action]}</h2><p>{descriptions[action]}</p></div></div>
    <Dropzone onFiles={onFiles} multiple={action === "Merge PDFs" || action === "Image to PDF"} title={files.length ? `${files.length} file${files.length === 1 ? "" : "s"} selected` : "Drop files here to get started"} caption={files.length ? files.map((file) => file.name).join(" · ") : "or click to browse from your device"} accept={type === "pdf" && action !== "Image to PDF" ? "application/pdf" : type === "image" ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,application/pdf"} />
    <div className="tool-footer"><div><ShieldCheck size={15} /><span>Files stay on your device and are never uploaded.</span></div><button className="button button-primary" disabled={!files.length || busy} onClick={onRun}><Sparkles size={15} /> {busy ? "Processing..." : "Run tool"} <ArrowRight size={15} /></button></div>
  </section>
    <aside className="panel tools-aside"><div className="section-title compact"><div><h3>Toolbox</h3><p>More ways to work</p></div></div><div className="toolbox-links">{(type === "pdf" ? ["PDF to Images", "Merge PDFs", "Split PDF"] : ["JPG to PNG", "PNG to JPG", "Resize Image", "Compress Image"]).map((option) => <button key={option} className={action === option ? "toolbox-link active" : "toolbox-link"} onClick={() => onAction(option)}><span className="toolbox-icon"><FileText size={16} /></span><span>{option}</span><ChevronRight size={15} /></button>)}</div><div className="tool-tip"><WandSparkles size={16} /><b>Good to know</b><p>{type === "pdf" ? "PDF documents are rendered locally. Large PDFs may take a little longer." : "Image conversions use your browser's canvas and preserve the original file."}</p></div></aside>
    <input ref={inputRef} className="hidden-input" type="file" accept={type === "pdf" ? "image/jpeg,image/png,image/webp,application/pdf" : "image/jpeg,image/png,image/webp"} multiple={action === "Merge PDFs" || action === "Image to PDF"} onChange={(event) => { if (event.target.files) onFiles(event.target.files); event.target.value = ""; }} />
  </div>;
}

function PrintCenter({ files, selected, onSelected, photo, copies, onCopies, orientation, onOrientation, color, onColor, paper, onPaper, onPrint }: {
  files: StudioFile[]; selected: string[]; onSelected: (ids: string[]) => void; photo: StudioFile | null; copies: number; onCopies: (value: number) => void;
  orientation: string; onOrientation: (value: string) => void; color: string; onColor: (value: string) => void; paper: string; onPaper: (value: string) => void; onPrint: () => void;
}) {
  const [printers, setPrinters] = useState<DesktopPrinter[] | null>(null);
  const [printerError, setPrinterError] = useState("");
  const items = [...files, ...(photo ? [photo] : [])];
  const validSelected = selected.filter((id) => items.some((item) => item.id === id));
  const toggle = (id: string) => onSelected(validSelected.includes(id) ? validSelected.filter((item) => item !== id) : [...validSelected, id]);
  useEffect(() => {
    if (!window.studioDesktop) return;
    let active = true;
    window.studioDesktop.getPrinters()
      .then((result) => { if (active) setPrinters(result); })
      .catch((error: unknown) => {
        if (active) setPrinterError(error instanceof Error ? error.message : "The operating system printer list could not be read.");
      });
    return () => { active = false; };
  }, []);
  return <div className="print-layout"><section className="panel print-preview-panel"><div className="panel-head"><div><h3>Print preview</h3><p>Review your pages before opening the system dialog.</p></div><span className="preview-count"><Files size={14} /> {validSelected.length || items.length} pages</span></div>
    {items.length ? <div className={`print-page-preview ${orientation === "Landscape" ? "landscape" : ""}`}>{items.filter((item) => validSelected.length === 0 || validSelected.includes(item.id)).slice(0, 4).map((item) => <div className="print-page" key={item.id}><img src={item.image} alt={item.name} style={{ filter: color === "Black & white" ? "grayscale(1)" : "none" }} /><span>{item.name}</span></div>)}</div> : <div className="print-empty"><Printer size={26} /><b>Nothing ready to print</b><span>Upload a document or create a photo first.</span></div>}
    <div className="print-privacy"><LockKeyhole size={14} /> Your print data is sent directly to your operating system's print dialog.</div>
  </section><aside className="panel print-settings"><div className="section-title compact"><div><h3>Print settings</h3><p>Choose your page options</p></div><Printer size={17} className="muted-icon" /></div>
    <label className="field-label" htmlFor="print-paper">Paper size</label><select id="print-paper" value={paper} onChange={(event) => onPaper(event.target.value)}><option>A4</option><option>A5</option><option>Letter</option><option>Legal</option></select>
    <label className="field-label" htmlFor="print-orientation">Orientation</label><select id="print-orientation" value={orientation} onChange={(event) => onOrientation(event.target.value)}><option>Portrait</option><option>Landscape</option></select>
    <label className="field-label" htmlFor="print-color">Colour mode</label><select id="print-color" value={color} onChange={(event) => onColor(event.target.value)}><option>Color</option><option>Black &amp; white</option></select>
    <div className="copies-row"><div><b>Copies</b><small>Number of copies to print</small></div><div className="stepper"><button onClick={() => onCopies(Math.max(1, copies - 1))} aria-label="Decrease copies">−</button><span>{copies}</span><button onClick={() => onCopies(Math.min(20, copies + 1))} aria-label="Increase copies">+</button></div></div>
    <div className="print-limit-note"><CircleHelp size={15} /><span>Printer selection and duplex options are controlled by your browser/OS print dialog. This web app cannot discover printers or print silently.</span></div>
    <button className="button button-primary full-button print-now" onClick={onPrint}><Printer size={16} /> Print / Open system dialog <ArrowRight size={15} /></button>
  </aside>
    <section className="panel selectable-files"><div className="section-title compact"><div><h3>Select pages</h3><p>Choose which documents to include</p></div><button className="text-button" onClick={() => onSelected(validSelected.length === items.length ? [] : items.map((item) => item.id))}>{validSelected.length === items.length && items.length > 0 ? "Clear selection" : "Select all"}</button></div>
      {items.length ? <div className="select-file-list">{items.map((item) => <label key={item.id} className="select-file-row"><input type="checkbox" checked={validSelected.includes(item.id)} onChange={() => toggle(item.id)} /><img src={item.image} alt="" /><span><b>{item.name}</b><small>{item.source === "pdf" ? "PDF page" : "Image file"}</small></span><Check size={15} /></label>)}</div> : <div className="empty-note">Documents you add will appear here.</div>}
    </section>
    {window.studioDesktop && <section className="panel printer-discovery"><div className="section-title compact"><div><h3>Printers on this computer</h3><p>Discovered through Electron and your operating system</p></div><span className="local-tool-tag"><HardDrive size={13} /> Desktop integration</span></div>
      {printerError ? <div className="printer-state-error"><CircleHelp size={15} />{printerError}</div> : printers === null ? <div className="printer-state"><span className="loading-dot" /> Checking system printers…</div> : printers.length ? <div className="printer-list">{printers.map((printer) => <div className="printer-row" key={printer.name}><span className="printer-row-icon"><Printer size={16} /></span><span><b>{printer.displayName || printer.name}</b><small>{printer.isDefault ? "Default printer" : "System printer"} · OS status {printer.status ?? "not reported"}</small></span><span className="printer-detected">{printer.isDefault ? "Default" : "Detected"}</span></div>)}</div> : <div className="printer-state">No printers were reported by this computer. The system print dialog is still available.</div>}
    </section>}
  </div>;
}

function RecentProjects({ files, photo, onOpen, onNavigate }: { files: StudioFile[]; photo: StudioFile | null; onOpen: (item: StudioFile) => void; onNavigate: (view: View) => void }) {
  const recent = [...files, ...(photo ? [photo] : [])];
  return <div className="recent-page"><div className="panel recent-project-panel"><div className="section-title"><div><h3>Recent projects</h3><p>Files loaded in your current browser session</p></div><span className="local-tool-tag"><LockKeyhole size={13} /> Session only</span></div>
    {recent.length ? <div className="project-grid">{recent.map((item) => <button className="project-card" key={item.id} onClick={() => onOpen(item)}><div className="project-image"><img src={item.image} alt="" /><span>{item.source === "pdf" ? "PDF PAGE" : "IMAGE"}</span></div><div className="project-card-info"><b>{item.name}</b><small>Available in this session</small><span>Open editor <ArrowRight size={13} /></span></div></button>)}</div> : <div className="empty-recent large-empty"><div className="empty-icon"><Layers size={22} /></div><b>Your workspace is ready</b><span>Upload a document to start a new project.</span><button className="button button-primary" onClick={() => onNavigate("Document Auto Crop")}><Plus size={15} /> Start a project</button></div>}
  </div></div>;
}

function SettingsPage({ theme, onTheme }: { theme: "light" | "dark"; onTheme: (theme: "light" | "dark") => void }) {
  return <div className="settings-layout"><section className="panel settings-section"><div className="section-title"><div><h3>Appearance</h3><p>Make the workspace comfortable for your studio.</p></div></div><div className="setting-row"><div className="setting-icon"><Sun size={18} /></div><div><b>Theme</b><small>Choose the look of your workspace</small></div><div className="theme-choice"><button className={theme === "light" ? "selected" : ""} onClick={() => onTheme("light")}><Sun size={14} /> Light</button><button className={theme === "dark" ? "selected" : ""} onClick={() => onTheme("dark")}><Moon size={14} /> Dark</button></div></div>
    <div className="setting-row"><div className="setting-icon green"><ShieldCheck size={18} /></div><div><b>Privacy mode</b><small>All file processing happens locally in your browser.</small></div><span className="enabled-pill"><Check size={13} /> Always on</span></div>
    <div className="setting-row"><div className="setting-icon amber"><HardDrive size={18} /></div><div><b>Temporary project data</b><small>Recent files are kept in memory only and cleared when you close this tab.</small></div><span className="enabled-pill neutral">Session only</span></div>
  </section><section className="panel settings-section"><div className="section-title"><div><h3>About this studio</h3><p>Tools for everyday document and print workflows.</p></div></div><div className="about-row"><div className="brand-icon"><ScanLine size={20} /></div><div><b>Document &amp; Print Studio</b><small>Version 1.0 · Browser edition</small></div></div><div className="settings-note"><CircleHelp size={16} /><span>Printer discovery, printer status, duplex printing, and margins are provided by your operating system's print dialog, not by a standard website.</span></div></section></div>;
}

function HelpPage() {
  const items = [
    ["How does auto-crop work?", "The local edge detector compares the document against the image background. It works best with a clear, contrasting background; adjust the crop sliders when the border is not detected accurately."],
    ["Are my documents uploaded?", "No. Images and PDFs are processed in this browser tab. Your files stay in memory and are cleared when you close the tab. Do not use shared devices for sensitive documents without clearing the browser session."],
    ["Can this website select my printer?", "No. Browsers do not grant websites silent access to installed printers. The Print Center opens your system print dialog, where you can choose a printer and supported options."],
    ["Does the photo maker remove backgrounds?", "This browser edition can fill transparent areas and adjust crop, brightness and contrast. It does not include an online background-removal service or an automatic subject-segmentation model."],
    ["How do I get a clean scan?", "Place the document flat in even light, avoid shadows, and use a contrasting surface. Upload JPG or PNG, select Auto-crop document, refine the crop, then export as PDF or JPG."],
  ];
  return <div className="help-layout"><section className="panel help-main"><div className="section-title"><div><h3>Help &amp; support</h3><p>Common questions about your local print studio.</p></div><span className="help-badge"><CircleHelp size={15} /> Help center</span></div>{items.map(([question, answer]) => <details className="faq-item" key={question}><summary>{question}<ChevronDown size={16} /></summary><p>{answer}</p></details>)}</section>
    <aside className="panel help-aside"><div className="help-aside-icon"><ShieldCheck size={21} /></div><h3>Private from the start</h3><p>No account, no uploads, no server storage. Your documents are handled locally in this browser session.</p><div className="help-divider" /><div className="help-fact"><Check size={14} /> Local document processing</div><div className="help-fact"><Check size={14} /> Originals remain unchanged</div><div className="help-fact"><Check size={14} /> No printer access without your permission</div></aside></div>;
}

export default App;

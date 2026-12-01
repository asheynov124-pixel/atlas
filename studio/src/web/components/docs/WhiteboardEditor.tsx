import { useEffect, useMemo, useRef, useState } from 'react';
import { Excalidraw, convertToExcalidrawElements, exportToBlob, exportToSvg, getSceneVersion, MainMenu, restoreElements } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import { ImageDown, FileImage } from 'lucide-react';
import { Spinner, toast } from '../ui';
import type { EditorProps } from './meta';

interface Board {
  elements: any[];
  appState: { viewBackgroundColor?: string };
  files: Record<string, any>;
  skeleton?: any[];
}

function useIsDark() {
  const [dark, setDark] = useState(() => !document.documentElement.classList.contains('light'));
  useEffect(() => {
    const o = new MutationObserver(() => setDark(!document.documentElement.classList.contains('light')));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => o.disconnect();
  }, []);
  return dark;
}

/**
 * Excalidraw canvas. AI-generated boards arrive as element skeletons and are converted to
 * real Excalidraw elements here (that conversion needs the browser's text measurement),
 * then saved back as a full scene.
 */
export default function WhiteboardEditor({ content, onChange, title }: EditorProps<Board>) {
  const dark = useIsDark();
  const api = useRef<any>(null);
  const lastVersion = useRef<number>(-1);
  const lastBg = useRef<string | undefined>(content.appState?.viewBackgroundColor);

  const initial = useMemo(() => {
    let elements = content.elements ?? [];
    let converted = false;
    if (!elements.length && content.skeleton?.length) {
      try {
        elements = convertToExcalidrawElements(content.skeleton as any, { regenerateIds: false }) as any[];
        converted = true;
      } catch (e) {
        console.error('Skeleton conversion failed', e);
        // Retry element-by-element so one bad element doesn't sink the board.
        elements = content.skeleton.flatMap((s: any) => {
          try {
            return convertToExcalidrawElements([s], { regenerateIds: false }) as any[];
          } catch {
            return [];
          }
        });
        converted = true;
      }
    }
    return { elements, converted };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist the conversion so the skeleton is only converted once.
  useEffect(() => {
    if (initial.converted) onChange({ elements: initial.elements, appState: { viewBackgroundColor: content.appState?.viewBackgroundColor ?? '#ffffff' }, files: content.files ?? {} });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const exportImage = async (kind: 'png' | 'svg') => {
    const a = api.current;
    if (!a) return;
    const elements = a.getSceneElements();
    if (!elements.length) return toast('The board is empty.', 'bad');
    const appState = { ...a.getAppState(), exportBackground: true, exportWithDarkMode: false };
    let blob: Blob;
    if (kind === 'png') blob = await exportToBlob({ elements, appState, files: a.getFiles(), mimeType: 'image/png', exportPadding: 24, getDimensions: (w: number, h: number) => ({ width: w * 2, height: h * 2, scale: 2 }) } as any);
    else {
      const svg = await exportToSvg({ elements, appState, files: a.getFiles(), exportPadding: 24 } as any);
      blob = new Blob([svg.outerHTML], { type: 'image/svg+xml' });
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${title.replace(/[^\w\s.-]+/g, '').trim() || 'whiteboard'}.${kind}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  };

  return (
    <div className="h-full w-full [&_.excalidraw]:h-full">
      <Excalidraw
        excalidrawAPI={(a: any) => {
          const firstTime = !api.current;
          api.current = a;
          // Text in AI boards was measured before Excalidraw's hand-drawn font loaded;
          // re-measure once fonts are ready so labels aren't clipped.
          if (firstTime && initial.converted) {
            const refresh = () => {
              const els = a.getSceneElements();
              if (!els.length) return;
              a.updateScene({ elements: restoreElements(els, null, { refreshDimensions: true, repairBindings: true }) });
              a.scrollToContent();
            };
            document.fonts.ready.then(() => setTimeout(refresh, 250));
            setTimeout(refresh, 1500);
          }
        }}
        theme={dark ? 'dark' : 'light'}
        initialData={{
          elements: initial.elements,
          appState: { viewBackgroundColor: content.appState?.viewBackgroundColor ?? '#ffffff' },
          files: content.files ?? {},
          scrollToContent: true,
        }}
        onChange={(elements: readonly any[], appState: any, files: any) => {
          const v = getSceneVersion(elements as any);
          const bg = appState?.viewBackgroundColor;
          if (v === lastVersion.current && bg === lastBg.current) return;
          const first = lastVersion.current === -1;
          lastVersion.current = v;
          lastBg.current = bg;
          if (first) return; // initial mount echo
          onChange({ elements: elements as any[], appState: { viewBackgroundColor: bg }, files: files ?? {} });
        }}
        UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false } }}
      >
        <MainMenu>
          <MainMenu.Item icon={<ImageDown className="size-4" />} onSelect={() => exportImage('png')}>
            Export PNG
          </MainMenu.Item>
          <MainMenu.Item icon={<FileImage className="size-4" />} onSelect={() => exportImage('svg')}>
            Export SVG
          </MainMenu.Item>
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.DefaultItems.ToggleTheme />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
      </Excalidraw>
    </div>
  );
}

export function WhiteboardLoading() {
  return (
    <div className="grid h-full place-items-center">
      <Spinner />
    </div>
  );
}

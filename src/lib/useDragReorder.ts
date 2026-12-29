import { useState, type DragEvent } from 'react';

/**
 * Shared HTML5 drag-and-drop list reorder state for multi-item workspaces.
 * Only intercepts drag events started from internal list items (`dragIdx !== null`)
 * so external file drops onto parent dropzones continue to work undisturbed.
 */
export function useDragReorder(
  disabled: boolean,
  onReorder: (fromIndex: number, toIndex: number) => void
) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const getItemDragProps = (idx: number) => ({
    draggable: !disabled,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      if (disabled) return;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(idx));
      setDragIdx(idx);
      setDragOverIdx(idx);
    },
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (disabled || dragIdx === null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dragOverIdx !== idx) setDragOverIdx(idx);
    },
    onDragLeave: () => {
      if (dragOverIdx === idx) setDragOverIdx(null);
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      if (!disabled && dragIdx !== null && dragIdx !== idx) {
        onReorder(dragIdx, idx);
      }
      setDragIdx(null);
      setDragOverIdx(null);
    },
    onDragEnd: () => {
      setDragIdx(null);
      setDragOverIdx(null);
    },
  });

  return {
    dragIdx,
    dragOverIdx,
    isDragging: dragIdx !== null,
    getItemDragProps,
  };
}

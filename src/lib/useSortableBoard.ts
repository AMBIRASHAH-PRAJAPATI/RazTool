import { useEffect, useState } from 'react';
import {
  draggable,
  dropTargetForElements,
  monitorForElements,
} from '@atlaskit/pragmatic-drag-and-drop/element/adapter';

export interface SortableItemHandlers {
  elementRef: (el: HTMLElement | null) => void;
  handleRef: (el: HTMLElement | null) => void;
  isDragging: boolean;
  isDropTarget: boolean;
}

/**
 * Thin wrapper around `@atlaskit/pragmatic-drag-and-drop` for sortable grids/lists.
 * Uses handle-only dragging so touching anywhere else on a card still scrolls the page.
 * Untested at 200+ items until verified in the Merge PDF pilot.
 */
export function useSortableBoard(
  boardKey: string,
  disabled: boolean,
  onReorder: (fromId: string, toId: string) => void
) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  useEffect(() => {
    if (disabled) {
      setDraggingId(null);
      setOverId(null);
      return;
    }

    return monitorForElements({
      canMonitor: ({ source }) => source.data.boardKey === boardKey,
      onDragStart: ({ source }) => {
        if (typeof source.data.itemId === 'string') setDraggingId(source.data.itemId);
      },
      onDrag: ({ location }) => {
        const top = location.current.dropTargets[0];
        if (top && typeof top.data.itemId === 'string') {
          setOverId(top.data.itemId);
        } else {
          setOverId(null);
        }
      },
      onDrop: ({ source, location }) => {
        const fromId = source.data.itemId;
        const target = location.current.dropTargets[0];
        const toId = target?.data.itemId;
        setDraggingId(null);
        setOverId(null);
        if (typeof fromId === 'string' && typeof toId === 'string' && fromId !== toId) {
          onReorder(fromId, toId);
        }
      },
    });
  }, [boardKey, disabled, onReorder]);

  return { draggingId, overId };
}

/**
 * Attaches Pragmatic DnD draggable + dropTarget behavior to one board item.
 */
export function attachSortableItem(
  element: HTMLElement | null,
  handle: HTMLElement | null,
  boardKey: string,
  itemId: string,
  disabled: boolean
): (() => void) | undefined {
  if (!element || disabled) return undefined;

  const cleanDrag = draggable({
    element,
    dragHandle: handle ?? element,
    getInitialData: () => ({ boardKey, itemId }),
  });

  const cleanDrop = dropTargetForElements({
    element,
    canDrop: ({ source }) =>
      source.data.boardKey === boardKey &&
      typeof source.data.itemId === 'string' &&
      source.data.itemId !== itemId,
    getData: () => ({ boardKey, itemId }),
  });

  return () => {
    cleanDrag();
    cleanDrop();
  };
}

/**
 * Marks something as being dragged. Nothing is handed to other windows or programs: the drag data
 * stays empty, and what moves is only known to our own page.
 */
export function startDrag(event: DragEvent): void {
  event.stopPropagation();
  if (event.dataTransfer === null) return;
  event.dataTransfer.clearData();
  event.dataTransfer.setData('application/x-besalock', '');
  event.dataTransfer.effectAllowed = 'move';
}

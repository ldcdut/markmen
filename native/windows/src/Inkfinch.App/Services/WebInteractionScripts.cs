namespace Inkfinch.App.Services;

internal static class WebInteractionScripts
{
    public const string Injection = """
        (() => {
          const VERSION = 1;
          if (window.__inkfinchWebInteraction && window.__inkfinchWebInteraction.version === VERSION) {
            return true;
          }

          const SOURCE_SELECTOR = 'textarea[aria-label="Markdown 源代码"]';
          const PROSE_SELECTOR = '.markdown-prose';
          const TEXT_EXTENSIONS = new Set([
            'md', 'markdown', 'mmd', 'mdown', 'mkd', 'mdwn', 'mdtxt', 'mdtext',
            'rmarkdown', 'rmd', 'apib', 'qmd', 'mdx', 'txt', 'text'
          ]);
          const IMAGE_EXTENSIONS = new Set([
            'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'ico'
          ]);
          const MIME_EXTENSIONS = new Map([
            ['image/png', 'png'],
            ['image/jpeg', 'jpg'],
            ['image/gif', 'gif'],
            ['image/webp', 'webp'],
            ['image/svg+xml', 'svg'],
            ['image/avif', 'avif'],
            ['image/bmp', 'bmp'],
            ['image/x-icon', 'ico'],
            ['image/vnd.microsoft.icon', 'ico']
          ]);
          const MAX_TEXT_BYTES = 8 * 1024 * 1024;
          const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
          const MAX_TOTAL_TEXT_BYTES = 24 * 1024 * 1024;
          const MAX_TOTAL_IMAGE_BYTES = 24 * 1024 * 1024;
          const MAX_TEXT_FILES = 20;
          const MAX_IMAGE_FILES = 12;

          let currentDocumentId = null;

          function sourceTextarea() {
            const element = document.querySelector(SOURCE_SELECTOR);
            return element instanceof HTMLTextAreaElement ? element : null;
          }

          function proseElement() {
            const element = document.querySelector(PROSE_SELECTOR);
            return element instanceof HTMLElement ? element : null;
          }

          function isProseEditable(prose) {
            if (!prose) return false;
            return prose.getAttribute('contenteditable') !== 'false' && prose.isContentEditable;
          }

          function messageFor(error) {
            if (error && typeof error.message === 'string' && error.message) return error.message;
            return String(error || '未知错误');
          }

          function setTextareaValue(textarea, nextValue) {
            const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
            if (descriptor && typeof descriptor.set === 'function') {
              descriptor.set.call(textarea, nextValue);
            } else {
              textarea.value = nextValue;
            }
          }

          function dispatchInput(element, inputType, data) {
            try {
              const event = typeof InputEvent === 'function'
                ? new InputEvent('input', {
                    bubbles: true,
                    cancelable: false,
                    inputType: inputType || 'insertText',
                    data: data == null ? null : String(data)
                  })
                : new Event('input', { bubbles: true });
              element.dispatchEvent(event);
            } catch {
              element.dispatchEvent(new Event('input', { bubbles: true }));
            }
          }

          function dispatchTextareaSelect(textarea) {
            textarea.dispatchEvent(new Event('select', { bubbles: true }));
          }

          function focusElement(element) {
            try {
              element.focus({ preventScroll: true });
            } catch {
              element.focus();
            }
          }

          function selectionWithin(prose) {
            const selection = window.getSelection();
            if (!selection || selection.rangeCount === 0) return null;
            const range = selection.getRangeAt(0);
            const container = range.commonAncestorContainer;
            const element = container.nodeType === Node.TEXT_NODE
              ? container.parentElement
              : container;
            if (!element || (element !== prose && !prose.contains(element))) return null;
            return { selection, range };
          }

          function prepareProseSelection(prose) {
            focusElement(prose);
            let entry = selectionWithin(prose);
            if (entry) return entry;
            const selection = window.getSelection();
            if (!selection) return null;
            const range = document.createRange();
            range.selectNodeContents(prose);
            range.collapse(false);
            selection.removeAllRanges();
            selection.addRange(range);
            return { selection, range };
          }

          function getSelectionState() {
            const textarea = sourceTextarea();
            if (textarea) {
              const start = textarea.selectionStart == null ? 0 : textarea.selectionStart;
              const end = textarea.selectionEnd == null ? start : textarea.selectionEnd;
              const editable = !textarea.readOnly && !textarea.disabled;
              const text = textarea.value.slice(start, end);
              return {
                ok: true,
                source: 'textarea',
                text,
                hasSelection: end > start,
                editable,
                readOnly: !editable,
                hasEditor: true,
                canDelete: editable && end > start
              };
            }

            const prose = proseElement();
            if (!prose) {
              return {
                ok: true,
                source: 'none',
                text: '',
                hasSelection: false,
                editable: false,
                readOnly: false,
                hasEditor: false,
                canDelete: false
              };
            }

            const selection = window.getSelection();
            const text = selection ? selection.toString() : '';
            const editable = isProseEditable(prose);
            return {
              ok: true,
              source: 'prose',
              text,
              hasSelection: text.length > 0,
              editable,
              readOnly: !editable,
              hasEditor: true,
              canDelete: editable && text.length > 0 && selectionWithin(prose) !== null
            };
          }

          function insertText(value) {
            const text = value == null ? '' : String(value);
            const textarea = sourceTextarea();
            if (textarea) {
              if (textarea.readOnly || textarea.disabled) {
                return { ok: false, reason: 'read-only' };
              }

              const start = textarea.selectionStart == null ? textarea.value.length : textarea.selectionStart;
              const end = textarea.selectionEnd == null ? start : textarea.selectionEnd;
              const normalized = text.replace(/\r\n?/g, '\n');
              focusElement(textarea);
              setTextareaValue(
                textarea,
                textarea.value.slice(0, start) + normalized + textarea.value.slice(end)
              );
              const caret = start + normalized.length;
              textarea.setSelectionRange(caret, caret);
              dispatchInput(textarea, 'insertText', normalized);
              dispatchTextareaSelect(textarea);
              return { ok: true };
            }

            const prose = proseElement();
            if (!prose) return { ok: false, reason: 'no-editor' };
            if (!isProseEditable(prose)) return { ok: false, reason: 'read-only' };

            const entry = prepareProseSelection(prose);
            if (!entry) return { ok: false, reason: 'error', error: '无法定位编辑选区。' };
            const normalized = text.replace(/\r\n?/g, '\n');

            try {
              if (document.execCommand('insertText', false, normalized)) {
                return { ok: true };
              }
            } catch {
              // Fall back to an explicit range edit below.
            }

            try {
              entry.range.deleteContents();
              const textNode = document.createTextNode(normalized);
              entry.range.insertNode(textNode);
              entry.range.setStartAfter(textNode);
              entry.range.collapse(true);
              entry.selection.removeAllRanges();
              entry.selection.addRange(entry.range);
              dispatchInput(prose, 'insertText', normalized);
              return { ok: true };
            } catch (error) {
              return { ok: false, reason: 'error', error: messageFor(error) };
            }
          }

          function deleteSelection() {
            const textarea = sourceTextarea();
            if (textarea) {
              if (textarea.readOnly || textarea.disabled) {
                return { ok: false, reason: 'read-only' };
              }

              const start = textarea.selectionStart == null ? 0 : textarea.selectionStart;
              const end = textarea.selectionEnd == null ? start : textarea.selectionEnd;
              if (end <= start) return { ok: false, reason: 'no-selection' };
              focusElement(textarea);
              setTextareaValue(
                textarea,
                textarea.value.slice(0, start) + textarea.value.slice(end)
              );
              textarea.setSelectionRange(start, start);
              dispatchInput(textarea, 'deleteContentBackward', null);
              dispatchTextareaSelect(textarea);
              return { ok: true };
            }

            const prose = proseElement();
            if (!prose) return { ok: false, reason: 'no-editor' };
            if (!isProseEditable(prose)) return { ok: false, reason: 'read-only' };
            focusElement(prose);
            const entry = selectionWithin(prose);
            if (!entry) return { ok: false, reason: 'outside-editor' };
            if (entry.range.collapsed) return { ok: false, reason: 'no-selection' };

            try {
              if (document.execCommand('delete', false)) {
                return { ok: true };
              }
            } catch {
              // Fall back to an explicit range edit below.
            }

            try {
              entry.range.deleteContents();
              entry.range.collapse(true);
              entry.selection.removeAllRanges();
              entry.selection.addRange(entry.range);
              dispatchInput(prose, 'deleteContentBackward', null);
              return { ok: true };
            } catch (error) {
              return { ok: false, reason: 'error', error: messageFor(error) };
            }
          }

          function selectAll() {
            const textarea = sourceTextarea();
            if (textarea) {
              focusElement(textarea);
              textarea.setSelectionRange(0, textarea.value.length);
              dispatchTextareaSelect(textarea);
              return { ok: true };
            }

            const prose = proseElement();
            if (!prose) return { ok: false, reason: 'no-editor' };
            focusElement(prose);
            try {
              if (document.execCommand('selectAll', false) && selectionWithin(prose)) {
                document.dispatchEvent(new Event('selectionchange'));
                return { ok: true };
              }
            } catch {
              // Fall back to an explicit document range below.
            }

            const selection = window.getSelection();
            if (!selection) {
              return { ok: false, reason: 'error', error: '无法访问页面选区。' };
            }

            const range = document.createRange();
            range.selectNodeContents(prose);
            selection.removeAllRanges();
            selection.addRange(range);
            document.dispatchEvent(new Event('selectionchange'));
            return { ok: true };
          }

          function extensionOf(name) {
            const value = String(name || '');
            const dot = value.lastIndexOf('.');
            return dot >= 0 && dot < value.length - 1
              ? value.slice(dot + 1).toLowerCase()
              : '';
          }

          function isImageCandidate(file) {
            const extension = extensionOf(file.name);
            const mime = String(file.type || '').toLowerCase();
            return IMAGE_EXTENSIONS.has(extension) || mime.startsWith('image/');
          }

          function isTextCandidate(file) {
            const extension = extensionOf(file.name);
            const mime = String(file.type || '').toLowerCase();
            return TEXT_EXTENSIONS.has(extension)
              || mime.startsWith('text/')
              || mime === 'application/x-markdown';
          }

          function readText(file) {
            if (typeof file.text === 'function') return file.text();
            return new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
              reader.readAsText(file, 'utf-8');
            });
          }

          function readBase64(file) {
            return new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => {
                const raw = typeof reader.result === 'string' ? reader.result : '';
                const comma = raw.indexOf(',');
                resolve(comma >= 0 ? raw.slice(comma + 1) : raw);
              };
              reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
              reader.readAsDataURL(file);
            });
          }

          function postHost(message) {
            const channel = window.chrome && window.chrome.webview;
            if (channel && typeof channel.postMessage === 'function') {
              channel.postMessage(message);
            }
          }

          async function processDroppedFiles(files) {
            const documents = [];
            const images = [];
            const skipped = [];
            let totalTextBytes = 0;
            let totalImageBytes = 0;

            for (const file of files) {
              const name = file && file.name ? file.name : '未命名';
              const size = Number(file && file.size ? file.size : 0);
              const mime = String((file && file.type) || '').toLowerCase();

              if (isImageCandidate(file)) {
                const extension = extensionOf(name) || MIME_EXTENSIONS.get(mime) || '';
                if (!IMAGE_EXTENSIONS.has(extension)) {
                  skipped.push({ name, reason: '不支持的图片格式' });
                  continue;
                }

                if (images.length >= MAX_IMAGE_FILES) {
                  skipped.push({ name, reason: `一次最多拖入 ${MAX_IMAGE_FILES} 张图片` });
                  continue;
                }

                if (size > MAX_IMAGE_BYTES) {
                  skipped.push({ name, reason: '图片超过 20 MB' });
                  continue;
                }

                if (totalImageBytes + size > MAX_TOTAL_IMAGE_BYTES) {
                  skipped.push({ name, reason: '图片总大小超过 24 MB' });
                  continue;
                }

                try {
                  const base64 = await readBase64(file);
                  images.push({ name, extension, base64 });
                  totalImageBytes += size;
                } catch (error) {
                  skipped.push({ name, reason: `读取图片失败：${messageFor(error)}` });
                }

                continue;
              }

              if (isTextCandidate(file)) {
                if (documents.length >= MAX_TEXT_FILES) {
                  skipped.push({ name, reason: `一次最多拖入 ${MAX_TEXT_FILES} 个文档` });
                  continue;
                }

                if (size > MAX_TEXT_BYTES) {
                  skipped.push({ name, reason: '文档超过 8 MB' });
                  continue;
                }

                if (totalTextBytes + size > MAX_TOTAL_TEXT_BYTES) {
                  skipped.push({ name, reason: '文档总大小超过 24 MB' });
                  continue;
                }

                try {
                  const content = await readText(file);
                  documents.push({ name, content });
                  totalTextBytes += size;
                } catch (error) {
                  skipped.push({ name, reason: `读取文档失败：${messageFor(error)}` });
                }

                continue;
              }

              skipped.push({ name, reason: '不支持的文件格式' });
            }

            postHost({
              type: 'webFileDrop',
              documentId: currentDocumentId,
              documents,
              images,
              skipped
            });
          }

          function hasFileDrag(event) {
            const transfer = event.dataTransfer;
            if (!transfer || !transfer.types) return false;
            for (let index = 0; index < transfer.types.length; index += 1) {
              if (String(transfer.types[index]).toLowerCase() === 'files') return true;
            }
            return false;
          }

          function onFileDragOver(event) {
            if (!hasFileDrag(event)) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
          }

          function onFileDrop(event) {
            if (!hasFileDrag(event)) return;
            event.preventDefault();
            event.stopPropagation();
            if (typeof event.stopImmediatePropagation === 'function') {
              event.stopImmediatePropagation();
            }

            const transfer = event.dataTransfer;
            const files = transfer && transfer.files ? Array.from(transfer.files) : [];
            if (files.length === 0) return;
            processDroppedFiles(files).catch((error) => {
              postHost({
                type: 'webFileDrop',
                documentId: currentDocumentId,
                documents: [],
                images: [],
                skipped: [{ name: '拖入的文件', reason: messageFor(error) }]
              });
            });
          }

          window.addEventListener('dragenter', onFileDragOver, true);
          window.addEventListener('dragover', onFileDragOver, true);
          window.addEventListener('drop', onFileDrop, true);

          const api = {
            version: VERSION,
            getDocumentId() {
              return currentDocumentId;
            },
            setDocumentId(value) {
              currentDocumentId = typeof value === 'string' && value.length > 0 ? value : null;
              return true;
            },
            getSelection: getSelectionState,
            insertText,
            deleteSelection,
            selectAll
          };
          window.__inkfinchWebInteraction = api;
          return true;
        })();
        """;
}

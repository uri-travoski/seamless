import './SignatureEditor.css';
import { useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import { toast } from '../../toast.ts';

function initialContent(value: string) {
  if (/<[a-z][^>]*>/i.test(value)) return value;
  const div = document.createElement('div');
  div.textContent = value;
  return div.innerHTML.replace(/\r?\n/g, '<br>');
}

export default function SignatureEditor({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const insert = (image: File) => {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(image.type) || image.size > 512 * 1024) {
      toast('Choose a PNG, JPEG, GIF or WebP up to 512 KB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => editor?.chain().focus().setImage({ src: String(reader.result), alt: image.name }).run();
    reader.readAsDataURL(image);
  };
  const editor = useEditor({
    content: initialContent(value),
    extensions: [StarterKit, Underline, Link.configure({ openOnClick: false }), TextStyle, Color, Image.configure({ allowBase64: true })],
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': 'Signature', 'aria-multiline': 'true', class: 'signature-content' },
      handlePaste: (_, event) => {
        const image = event.clipboardData?.files[0];
        if (!image || event.clipboardData?.types.includes('text/html')) return false;
        insert(image);
        return true;
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? '' : editor.getHTML()),
  });
  if (!editor) return null;
  const link = () => {
    const url = window.prompt('Link address (clear to remove)', editor.getAttributes('link').href || '');
    if (url === null) return;
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!url.trim()) return chain.unsetLink().run();
    const href = /^[a-z]+:/i.test(url.trim()) ? url.trim() : 'https://' + url.trim();
    if (!/^(https?:\/\/|mailto:|tel:)/i.test(href)) return toast('Use a web, email or phone link.', 'error');
    if (editor.state.selection.empty && !editor.isActive('link')) {
      chain.insertContent({ type: 'text', text: url.trim(), marks: [{ type: 'link', attrs: { href } }] }).run();
    } else chain.setLink({ href }).run();
  };
  return <div className="signature-editor">
    <div role="toolbar" aria-label="Signature formatting" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}
      onMouseDown={e => { if ((e.target as Element).closest('button')) e.preventDefault(); }}>
      {(['bold', 'italic', 'underline'] as const).map(mark =>
        <button key={mark} type="button" className="btn ghost" aria-pressed={editor.isActive(mark)}
          style={{ textTransform: 'capitalize', fontWeight: mark === 'bold' ? 700 : 400, fontStyle: mark === 'italic' ? 'italic' : 'normal', textDecoration: mark === 'underline' ? mark : undefined }}
          onClick={() => editor.chain().focus().toggleMark(mark).run()}>{mark}</button>)}
      <input type="color" aria-label="Text colour" title="Text colour" onChange={e => editor.chain().focus().setColor(e.target.value).run()} />
      <button type="button" className="btn ghost" onClick={link}>Link</button>
      <button type="button" className="btn ghost" onClick={() => file.current?.click()}>Image</button>
      <input hidden type="file" ref={file} accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={e => { const image = e.target.files?.[0]; if (image) insert(image); e.target.value = ''; }} />
    </div>
    <EditorContent editor={editor} />
  </div>;
}

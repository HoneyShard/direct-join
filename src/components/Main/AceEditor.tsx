import { type Editor, edit } from "ace-builds";
import { useEffect, useRef } from "react";
import "ace-builds/src-noconflict/mode-lua";
import "ace-builds/src-noconflict/theme-one_dark";
import "ace-builds/src-noconflict/ext-language_tools";
import "ace-builds/src-noconflict/ext-searchbox";

interface Props {
    value: string;
    readOnly: boolean;
    onChange: (value: string) => void;
    onExecute: () => void;
}

export default function AceEditor({
    value,
    readOnly,
    onChange,
    onExecute,
}: Props) {
    const hostRef = useRef<HTMLDivElement>(null);
    const editorRef = useRef<Editor | null>(null);
    const onChangeRef = useRef(onChange);
    const onExecuteRef = useRef(onExecute);
    const initialValueRef = useRef(value);
    const initialReadOnlyRef = useRef(readOnly);

    useEffect(() => {
        onChangeRef.current = onChange;
    }, [onChange]);

    useEffect(() => {
        onExecuteRef.current = onExecute;
    }, [onExecute]);

    useEffect(() => {
        if (!hostRef.current) return;

        const editor = edit(hostRef.current, {
            theme: "ace/theme/one_dark",
            mode: "ace/mode/lua",
            fontSize: 13,
            fontFamily:
                "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
            showLineNumbers: true,
            showGutter: true,
            highlightActiveLine: true,
            highlightSelectedWord: true,
            displayIndentGuides: true,
            showFoldWidgets: true,
            showPrintMargin: false,
            useSoftTabs: true,
            tabSize: 4,
            wrap: false,
            enableBasicAutocompletion: true,
            enableLiveAutocompletion: true,
            enableSnippets: true,
            behavioursEnabled: true,
        });
        editor.session.setUseWorker(false);
        editor.setValue(initialValueRef.current, -1);
        editor.setReadOnly(initialReadOnlyRef.current);
        editor.textInput
            .getElement()
            .setAttribute("aria-label", "Luau script editor");
        editor.commands.addCommand({
            name: "executeScript",
            bindKey: { win: "Ctrl-Enter", mac: "Command-Enter" },
            exec: () => onExecuteRef.current(),
        });

        const handleChange = () => onChangeRef.current(editor.getValue());
        editor.session.on("change", handleChange);
        editorRef.current = editor;

        const resizeObserver = new ResizeObserver(() => editor.resize());
        resizeObserver.observe(hostRef.current);

        return () => {
            resizeObserver.disconnect();
            editor.session.off("change", handleChange);
            editor.destroy();
            editorRef.current = null;
        };
        // The editor owns its value after initialization; props sync it below.
    }, []);

    useEffect(() => {
        const editor = editorRef.current;
        if (!editor || editor.getValue() === value) return;
        editor.setValue(value, -1);
    }, [value]);

    useEffect(() => {
        editorRef.current?.setReadOnly(readOnly);
    }, [readOnly]);

    return <div ref={hostRef} style={editorHostStyle} />;
}

const editorHostStyle: React.CSSProperties = {
    flex: "1 1 0",
    width: "100%",
    minHeight: 0,
    overflow: "hidden",
};

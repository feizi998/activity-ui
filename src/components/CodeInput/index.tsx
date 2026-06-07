import styles from './index.module.css';

interface CodeInputProps {
  value: string;
  onChange: (value: string) => void;
  /** true 时省略顶部 header 和卡片外壳，由父容器接管视觉框架 */
  bare?: boolean;
}

const PLACEHOLDER_CODE = `export default function MyCard() {
  return (
    <div className="card">
      <h2>标题</h2>
      <p>这是一段描述文字</p>
      <button>点击我</button>
    </div>
  );
}`;

export default function CodeInput({ value, onChange, bare = false }: CodeInputProps) {
  return (
    <div className={`${styles.container} ${bare ? styles.containerBare : ''}`}>
      {!bare && (
        <div className={styles.header}>
          <div className={styles.titleRow}>
            <span className={styles.icon}>📋</span>
            <h3 className={styles.title}>代码输入</h3>
          </div>
          <span className={styles.hint}>粘贴你的 React 组件代码，需 export default 一个函数组件</span>
        </div>
      )}
      <div className={styles.editorWrapper}>
        <textarea
          className={styles.editor}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={PLACEHOLDER_CODE}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
        />
        <div className={styles.lineNumbers}>
          {(value || PLACEHOLDER_CODE).split('\n').map((_, index) => (
            <span key={index} className={styles.lineNumber}>
              {index + 1}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

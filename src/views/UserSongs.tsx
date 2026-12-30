import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { readUserSmf, titleFromFileName, type UserSongs as UserSongStore } from '../library/userSongs'
import './UserSongs.css'

export interface UserSongsProps {
  userSongs: UserSongStore
  onSelect(songID: string): void
  /** 足した・消したあとに呼ぶ（親が曲の一覧を作り直す） */
  onChange(): void
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : '読み込めませんでした')

/** 自分の曲。端末の MIDI ファイルを開いて曲名を付けて足す。消すときは確認を出す */
export function UserSongs({ userSongs, onSelect, onChange }: UserSongsProps) {
  const fileRef = useRef<HTMLInputElement>(null)
  // 開いたファイル（曲名を決める前）
  const [pending, setPending] = useState<Uint8Array | null>(null)
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [removingID, setRemovingID] = useState<string | null>(null)

  const open = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // 同じファイルをもう一度選べるようにする
    if (!file) return
    setError('')
    setPending(null)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      readUserSmf(bytes)
      setTitle(titleFromFileName(file.name))
      setPending(bytes)
    } catch (err) {
      setError(messageOf(err))
    }
  }

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!pending) return
    try {
      userSongs.add(title, pending)
      setPending(null)
      setError('')
      onChange()
    } catch (err) {
      setError(messageOf(err))
    }
  }

  const remove = (id: string) => {
    try {
      userSongs.remove(id)
      setError('')
      onChange()
    } catch (err) {
      setError(messageOf(err))
    }
    setRemovingID(null)
  }

  const entries = userSongs.entries()
  return (
    <div className="user-songs">
      <input
        ref={fileRef}
        type="file"
        hidden
        accept=".mid,.midi,audio/midi,audio/mid,audio/x-midi,audio/sp-midi"
        onChange={(e) => void open(e)}
      />
      {pending ? (
        <form className="user-songs__form" onSubmit={add}>
          <input
            className="user-songs__name"
            aria-label="曲名"
            placeholder="曲名"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button type="button" className="user-songs__button" onClick={() => setPending(null)}>
            キャンセル
          </button>
          <button type="submit" className="user-songs__button is-primary" disabled={title.trim() === ''}>
            追加
          </button>
        </form>
      ) : (
        <button type="button" className="user-songs__button is-primary" onClick={() => fileRef.current?.click()}>
          MIDI ファイルを開く
        </button>
      )}
      {error && (
        <p className="user-songs__error" role="alert">
          {error}
        </p>
      )}
      <p className="user-songs__note">曲はこの端末のブラウザの中だけに保存され、どこにも送られません。</p>
      <ul className="user-songs__list">
        {entries.map((song) => (
          <li key={song.id} className="user-songs__row">
            <button type="button" className="user-songs__song" onClick={() => onSelect(song.id)}>
              {song.title.ja}
            </button>
            {removingID === song.id ? (
              <>
                <button type="button" className="user-songs__button" autoFocus onClick={() => setRemovingID(null)}>
                  やめる
                </button>
                <button type="button" className="user-songs__button is-primary" onClick={() => remove(song.id)}>
                  本当に消す
                </button>
              </>
            ) : (
              <button
                type="button"
                className="user-songs__button"
                aria-label={`${song.title.ja}を消す`}
                onClick={() => setRemovingID(song.id)}
              >
                消す
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { router, Stack, useFocusEffect } from 'expo-router';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '../../../components/Text';

import { actionSheet, confirm, prompt, SheetAction, toast, toastError } from '../../../components/dialogs';
import { Badge, Button, EmptyState, ErrorBanner, IconButton, IconName, Loading, Muted, Row, SearchBar } from '../../../components/ui';
import { useCurrentDevice, withConnection } from '../../../lib/hooks';
import {
  archivePath,
  chmodPath,
  copyPath,
  createFile,
  deletePath,
  extractArchive,
  FileEntry,
  homeDir,
  listDir,
  makeDir,
  renamePath,
  searchFiles,
  sortEntries,
} from '../../../lib/pi/files';
import { baseName, formatBytes, joinPath, parentPath } from '../../../lib/shell';
import type { Connection } from '../../../lib/ssh/connection';
import { spacing, useTheme } from '../../../theme';

const TEXT_EXT = /\.(txt|md|py|js|ts|json|ya?ml|toml|ini|conf|cfg|sh|bash|zsh|env|service|timer|log|csv|xml|html?|css|c|h|cpp|rs|go|java|rb|php|lua|sql|properties|list|rules)$/i;
const ARCHIVE = /\.(zip|tar|tar\.gz|tgz|tar\.xz|tar\.bz2)$/i;

function iconFor(e: FileEntry, t: ReturnType<typeof useTheme>): { icon: IconName; color: string } {
  if (e.isDirLike) return { icon: e.type === 'link' ? 'folder-open-outline' : 'folder', color: t.text };
  if (ARCHIVE.test(e.name)) return { icon: 'archive-outline', color: t.textMuted };
  if (/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(e.name)) return { icon: 'image-outline', color: t.textMuted };
  if (/\.(py|js|ts|sh|c|cpp|rs|go)$/i.test(e.name)) return { icon: 'code-slash-outline', color: t.primary };
  return { icon: 'document-text-outline', color: t.textFaint };
}

function modeString(mode: string, isDir: boolean) {
  const bits = mode.slice(-3).split('').map(Number);
  const rwx = bits.map((b) => `${b & 4 ? 'r' : '-'}${b & 2 ? 'w' : '-'}${b & 1 ? 'x' : '-'}`).join('');
  return `${isDir ? 'd' : '-'}${rwx}`;
}

export default function FilesScreen() {
  const t = useTheme();
  const { device } = useCurrentDevice();
  const [path, setPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>();
  const [showHidden, setShowHidden] = useState(false);
  const [sudo, setSudo] = useState(false);
  const [filter, setFilter] = useState('');
  const [searchResults, setSearchResults] = useState<FileEntry[] | null>(null);
  const [clip, setClip] = useState<{ op: 'copy' | 'move'; path: string } | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  const run = useCallback(<T,>(fn: (c: Connection) => Promise<T>) => withConnection(device!, fn), [device]);

  const load = useCallback(
    async (dir: string, mode: 'initial' | 'refresh' = 'initial') => {
      if (mode === 'refresh') setRefreshing(true);
      else setLoading(true);
      try {
        const list = await run((c) => listDir(c, dir, sudo));
        setEntries(list);
        setError(undefined);
      } catch (e) {
        setError(e);
        setEntries([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [run, sudo]
  );

  useEffect(() => {
    if (!device) return;
    run(homeDir)
      .then(setPath)
      .catch((e) => {
        setError(e);
        setPath('/');
      });
  }, [device, run]);

  useEffect(() => {
    if (path) {
      setFilter('');
      setSearchResults(null);
      load(path);
    }
  }, [path, load]);

  // Android back button goes up a directory first.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (path && path !== '/') {
          setPath(parentPath(path));
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [path])
  );

  const visible = useMemo(() => {
    const base = searchResults ?? sortEntries(entries, showHidden);
    if (!filter || searchResults) return base;
    const f = filter.toLowerCase();
    return base.filter((e) => e.name.toLowerCase().includes(f));
  }, [entries, showHidden, filter, searchResults]);

  if (!device) return <Loading />;

  const refresh = () => {
    if (path) load(path, 'refresh');
  };

  const act = async (label: string, fn: (c: Connection) => Promise<unknown>, success?: string) => {
    setProgress(label);
    try {
      await run(fn);
      if (success) toast(success, 'success');
      refresh();
    } catch (e) {
      toastError(e);
    } finally {
      setProgress(null);
    }
  };

  const openEntry = (e: FileEntry) => {
    if (e.isDirLike) return setPath(e.path);
    if (TEXT_EXT.test(e.name) || !e.name.includes('.') || e.size < 256 * 1024) {
      router.push({ pathname: '/device/[deviceId]/editor', params: { deviceId: device.id, path: e.path, sudo: sudo ? '1' : '' } });
    } else {
      showActions(e);
    }
  };

  const download = async (e: FileEntry) => {
    if (device.demo) return toast('Downloads are not available in demo mode', 'error');
    setProgress(`Downloading ${e.name}…`);
    try {
      const dir = new Directory(Paths.cache, 'downloads');
      if (!dir.exists) dir.create({ intermediates: true });
      const existing = new File(dir, e.name);
      if (existing.exists) existing.delete();
      const local = await run((c) => c.transport.download(e.path, dir.uri, (p) => setProgress(`Downloading ${e.name}… ${p}%`)));
      const uri = local.startsWith('file://') ? local : `file://${local}`;
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { dialogTitle: e.name });
      else toast(`Saved to ${local}`, 'success');
    } catch (err) {
      toastError(err);
    } finally {
      setProgress(null);
    }
  };

  const upload = async () => {
    if (!path) return;
    if (device.demo) return toast('Uploads are not available in demo mode', 'error');
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
    if (res.canceled) return;
    for (const asset of res.assets) {
      setProgress(`Uploading ${asset.name}…`);
      try {
        // The native uploader keeps the local file name, so stage it under its real name.
        const stage = new Directory(Paths.cache, `upload-${Date.now()}`);
        stage.create({ intermediates: true });
        const staged = new File(stage, asset.name);
        new File(asset.uri).copy(staged);
        await run((c) => c.transport.upload(staged.uri, path, (p) => setProgress(`Uploading ${asset.name}… ${p}%`)));
        stage.delete();
        toast(`Uploaded ${asset.name}`, 'success');
      } catch (err) {
        toastError(err);
      }
    }
    setProgress(null);
    refresh();
  };

  const showActions = (e: FileEntry) => {
    const actions: SheetAction[] = [];
    if (!e.isDirLike) actions.push({ label: 'Open in editor', icon: 'create-outline', onPress: () => router.push({ pathname: '/device/[deviceId]/editor', params: { deviceId: device.id, path: e.path, sudo: sudo ? '1' : '' } }) });
    if (!e.isDirLike) actions.push({ label: 'Download / share', icon: 'download-outline', onPress: () => download(e) });
    actions.push(
      {
        label: 'Rename',
        icon: 'pencil-outline',
        onPress: async () => {
          const name = await prompt({ title: 'Rename', defaultValue: e.name });
          if (name && name !== e.name) act('Renaming…', (c) => renamePath(c, e.path, joinPath(parentPath(e.path), name), sudo));
        },
      },
      { label: 'Copy', icon: 'copy-outline', onPress: () => (setClip({ op: 'copy', path: e.path }), toast('Navigate to a folder and tap Paste')) },
      { label: 'Move', icon: 'move-outline', onPress: () => (setClip({ op: 'move', path: e.path }), toast('Navigate to a folder and tap Paste')) },
      {
        label: `Permissions (${e.mode})`,
        icon: 'lock-closed-outline',
        onPress: async () => {
          const mode = await prompt({ title: 'Change permissions', message: 'Octal mode, e.g. 644, 755, 600', defaultValue: e.mode, keyboardType: 'numeric' });
          if (mode && mode !== e.mode) act('Updating…', (c) => chmodPath(c, e.path, mode, sudo));
        },
      },
      { label: 'Compress (.tar.gz)', icon: 'archive-outline', onPress: () => act('Compressing…', (c) => archivePath(c, e.path), 'Archive created') }
    );
    if (ARCHIVE.test(e.name)) actions.push({ label: 'Extract here', icon: 'folder-open-outline', onPress: () => act('Extracting…', (c) => extractArchive(c, e.path), 'Extracted') });
    actions.push(
      { label: 'Copy path', icon: 'link-outline', onPress: () => Clipboard.setStringAsync(e.path).then(() => toast('Path copied')) },
      {
        label: 'Delete',
        icon: 'trash-outline',
        destructive: true,
        onPress: async () => {
          if (await confirm({ title: `Delete ${e.name}?`, message: e.isDirLike ? 'The folder and everything inside it will be permanently deleted.' : 'This cannot be undone.', confirmText: 'Delete', destructive: true }))
            act('Deleting…', (c) => deletePath(c, e.path, sudo), 'Deleted');
        },
      }
    );
    actionSheet(actions, e.path);
  };

  const paste = () => {
    if (!clip || !path) return;
    const target = joinPath(path, baseName(clip.path));
    act(clip.op === 'copy' ? 'Copying…' : 'Moving…', (c) => (clip.op === 'copy' ? copyPath(c, clip.path, target, sudo) : renamePath(c, clip.path, target, sudo)), 'Done');
    setClip(null);
  };

  const newItem = () =>
    actionSheet([
      {
        label: 'New folder',
        icon: 'folder-outline',
        onPress: async () => {
          const name = await prompt({ title: 'New folder', placeholder: 'folder-name' });
          if (name && path) act('Creating…', (c) => makeDir(c, joinPath(path, name), sudo));
        },
      },
      {
        label: 'New file',
        icon: 'document-outline',
        onPress: async () => {
          const name = await prompt({ title: 'New file', placeholder: 'notes.txt' });
          if (name && path) act('Creating…', (c) => createFile(c, joinPath(path, name), sudo));
        },
      },
      { label: 'Upload from phone', icon: 'cloud-upload-outline', onPress: upload },
    ]);

  const deepSearch = async () => {
    if (!filter.trim() || !path) return;
    setProgress('Searching…');
    try {
      setSearchResults(await run((c) => searchFiles(c, path, filter.trim())));
    } catch (e) {
      toastError(e);
    } finally {
      setProgress(null);
    }
  };

  const crumbs = (path ?? '/').split('/').filter(Boolean);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen
        options={{
          title: 'Files',
          headerRight: () => (
            <Row gap={8}>
              <IconButton filled icon={showHidden ? 'eye' : 'eye-off-outline'} onPress={() => setShowHidden((s) => !s)} accessibilityLabel="Toggle hidden files" />
              <IconButton filled icon={sudo ? 'shield' : 'shield-outline'} color={sudo ? t.danger : undefined} onPress={() => { setSudo((s) => !s); toast(sudo ? 'Normal mode' : 'Root mode: listing and changes use sudo'); }} accessibilityLabel="Toggle root mode" />
              <IconButton filled icon="add-circle-outline" onPress={newItem} accessibilityLabel="New" />
            </Row>
          ),
        }}
      />
      <View style={{ backgroundColor: t.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.md, paddingVertical: 10, alignItems: 'center' }}>
          <Pressable onPress={() => setPath('/')} hitSlop={6}>
            <Ionicons name="server-outline" size={16} color={t.primary} />
          </Pressable>
          {crumbs.map((c, i) => (
            <Row key={i} gap={2}>
              <Ionicons name="chevron-forward" size={14} color={t.textFaint} />
              <Pressable onPress={() => setPath('/' + crumbs.slice(0, i + 1).join('/'))} hitSlop={6}>
                <Text style={{ color: i === crumbs.length - 1 ? t.text : t.primary, fontWeight: i === crumbs.length - 1 ? '600' : '400', fontFamily: t.mono, fontSize: 13 }}>{c}</Text>
              </Pressable>
            </Row>
          ))}
        </ScrollView>
        <View style={{ paddingHorizontal: spacing.md, paddingBottom: 10 }}>
          <SearchBar
            value={filter}
            onChangeText={(s) => {
              setFilter(s);
              if (!s) setSearchResults(null);
            }}
            placeholder="Filter (tap Search for subfolders)"
          />
        </View>
        {(clip || progress || sudo || filter) && (
          <Row style={{ paddingHorizontal: spacing.md, paddingBottom: 10, flexWrap: 'wrap' }}>
            {sudo && <Badge label="ROOT MODE" color={t.danger} />}
            {progress && <Muted>{progress}</Muted>}
            {!!filter && !searchResults && <Button small variant="secondary" icon="search" title="Search subfolders" onPress={deepSearch} />}
            {clip && (
              <>
                <Button small icon="clipboard-outline" title={`Paste (${clip.op})`} onPress={paste} />
                <Button small variant="secondary" title="Cancel" onPress={() => setClip(null)} />
              </>
            )}
          </Row>
        )}
      </View>
      {error ? (
        <View style={{ padding: spacing.lg }}>
          <ErrorBanner error={error} onRetry={refresh} />
          {path !== '/' && <Button variant="secondary" title="Go up" icon="arrow-up" onPress={() => setPath(parentPath(path ?? '/'))} />}
        </View>
      ) : loading ? (
        <Loading />
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(e) => e.path}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}
          ListHeaderComponent={
            path && path !== '/' && !searchResults ? (
              <Pressable onPress={() => setPath(parentPath(path))} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: spacing.md, paddingHorizontal: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }, pressed && { backgroundColor: t.surfaceAlt }]}>
                <Ionicons name="return-up-back" size={20} color={t.textMuted} />
                <Text style={{ color: t.textMuted }}>..</Text>
              </Pressable>
            ) : undefined
          }
          ListEmptyComponent={<EmptyState icon="folder-open-outline" title={searchResults ? 'No matches' : 'Empty folder'} />}
          renderItem={({ item }) => {
            const ic = iconFor(item, t);
            return (
              <Pressable
                onPress={() => openEntry(item)}
                onLongPress={() => showActions(item)}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }, pressed && { backgroundColor: t.surfaceAlt }]}
              >
                <Ionicons name={ic.icon} size={24} color={ic.color} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ color: t.text, fontSize: 15 }}>
                    {searchResults ? item.path.replace(`${path}/`, '') : item.name}
                    {item.type === 'link' && <Text style={{ color: t.textFaint }}> → {item.linkTarget}</Text>}
                  </Text>
                  <Text style={{ color: t.textFaint, fontSize: 11, marginTop: 2, fontFamily: t.mono }}>
                    {modeString(item.mode, item.isDirLike)} {item.owner} {item.isDirLike ? '' : `· ${formatBytes(item.size)}`} · {new Date(item.mtime).toLocaleDateString()}
                  </Text>
                </View>
                <IconButton icon="ellipsis-vertical" size={18} color={t.textFaint} onPress={() => showActions(item)} accessibilityLabel="File actions" />
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

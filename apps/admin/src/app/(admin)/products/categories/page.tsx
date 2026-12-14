"use client";

import { useEffect, useRef, useState } from "react";
import { GripVertical, Plus, X } from "lucide-react";
import type { AdminCategoryRow } from "@sidi/shared";
import { Button, TextField, Toggle, cx } from "@sidi/ui";
import { api } from "@/lib/api";
import { plural } from "@/lib/format";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, Modal, Overline, PageHeader } from "@/components/ui";
import styles from "./categories.module.css";

/** "Admin: Categories" */
export default function CategoriesPage() {
  const { isMain } = useAdmin();
  const { data, error: loadError, reload, setData } = useLoad(() => api.categories(), "categories");
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data && (!selected || !data.some((c) => c.id === selected))) setSelected(data[0]?.id ?? null);
  }, [data, selected]);

  const act = async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That didn't work.");
    }
  };

  const drop = (target: string) => {
    if (!data || !dragging || dragging === target) return;
    const ids = data.map((c) => c.id).filter((id) => id !== dragging);
    ids.splice(ids.indexOf(target), 0, dragging);
    setData(ids.map((id) => data.find((c) => c.id === id)!));
    setDragging(null);
    void act(() => api.reorderCategories(ids));
  };

  const current = data?.find((c) => c.id === selected) ?? null;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Products", href: "/products" }, { label: "Categories" }]}
        title="Categories"
        subtitle="The categories and sub-categories shoppers browse. Drag to change the order in the menu."
        actions={
          isMain && (
            <Button
              variant="brand"
              size="medium"
              icon={<Plus aria-hidden strokeWidth={2} />}
              onClick={() => setAdding(true)}
            >
              Add category
            </Button>
          )
        }
      />
      {(loadError || error) && <ErrorNote>{loadError ?? error}</ErrorNote>}
      {!data ? (
        !loadError && <Loading />
      ) : (
        <div className={styles.columns}>
          <Card className={styles.list}>
            <ul>
              {data.map((category) => (
                <li
                  key={category.id}
                  className={cx(
                    styles.row,
                    selected === category.id && styles.selected,
                    dragging === category.id && styles.dragging,
                  )}
                  draggable={isMain}
                  onDragStart={() => setDragging(category.id)}
                  onDragEnd={() => setDragging(null)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => drop(category.id)}
                >
                  <GripVertical aria-hidden strokeWidth={2} className={styles.grip} />
                  <button type="button" className={styles.pick} onClick={() => setSelected(category.id)}>
                    {category.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- category images come from the API host
                      <img src={category.imageUrl} alt="" className={styles.photo} />
                    ) : (
                      <span className={styles.photo} />
                    )}
                    <span className={styles.text}>
                      <strong>{category.name}</strong>
                      <span>
                        {plural(category.subCount, "sub-category", "sub-categories")} ·{" "}
                        {plural(category.productCount, "product")}
                      </span>
                    </span>
                  </button>
                  <Toggle
                    label={`Show ${category.name} to shoppers`}
                    checked={category.shown}
                    disabled={!isMain}
                    onChange={(event) => {
                      const shown = event.target.checked;
                      setData(data.map((c) => (c.id === category.id ? { ...c, shown } : c)));
                      void act(() => api.updateCategory(category.id, { shown }));
                    }}
                  />
                  <span className={styles.state}>{category.shown ? "Shown" : "Hidden"}</span>
                </li>
              ))}
            </ul>
          </Card>
          {current && (
            <EditCategory
              key={current.id}
              category={current}
              canEdit={isMain}
              act={act}
              onDeleted={() => setSelected(null)}
            />
          )}
        </div>
      )}
      {adding && (
        <AddCategory
          onClose={() => setAdding(false)}
          onAdded={async (id) => {
            setAdding(false);
            await reload();
            setSelected(id);
          }}
        />
      )}
    </>
  );
}

function EditCategory({
  category,
  canEdit,
  act,
  onDeleted,
}: {
  category: AdminCategoryRow;
  canEdit: boolean;
  act: (work: () => Promise<unknown>) => Promise<void>;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(category.name);
  const [adding, setAdding] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const addSub = async (parentId: string) => {
    if (newName.trim().length < 2) return setAdding(null);
    await act(() => api.addCategory({ name: newName.trim(), parentId }));
    setNewName("");
    setAdding(null);
  };

  return (
    <Card title="Edit category" className={styles.edit}>
      <TextField label="Name" value={name} disabled={!canEdit} onChange={(event) => setName(event.target.value)} />
      <div className={styles.group}>
        <span className={styles.label}>Image</span>
        <div className={styles.image}>
          {category.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- category images come from the API host
            <img src={category.imageUrl} alt="" />
          ) : (
            <span />
          )}
          {canEdit && (
            <button type="button" className={styles.link} onClick={() => file.current?.click()}>
              {category.imageUrl ? "Replace image" : "Add image"}
            </button>
          )}
          <input
            ref={file}
            type="file"
            hidden
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              if (chosen) void act(() => api.categoryImage(category.id, chosen));
            }}
          />
        </div>
      </div>
      <div className={styles.group}>
        <span className={styles.label}>Sub-categories</span>
        {category.groups.length === 0 && <p className={styles.fine}>No sub-categories yet.</p>}
        {category.groups.map((group) => (
          <div key={group.id} className={styles.subGroup}>
            <Overline>{group.name}</Overline>
            <div className={styles.chips}>
              {group.subs.map((sub) => (
                <span key={sub.id} className={styles.chip}>
                  {sub.name}
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`Remove ${sub.name}`}
                      onClick={() => void act(() => api.deleteCategory(sub.id))}
                    >
                      <X aria-hidden strokeWidth={2} />
                    </button>
                  )}
                </span>
              ))}
              {canEdit &&
                (adding === group.id ? (
                  <input
                    autoFocus
                    className={styles.newChip}
                    value={newName}
                    placeholder="Name"
                    onChange={(event) => setNewName(event.target.value)}
                    onBlur={() => void addSub(group.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void addSub(group.id);
                      if (event.key === "Escape") setAdding(null);
                    }}
                  />
                ) : (
                  <button type="button" className={styles.add} onClick={() => (setNewName(""), setAdding(group.id))}>
                    <Plus aria-hidden strokeWidth={2} />
                    Add
                  </button>
                ))}
            </div>
          </div>
        ))}
        {canEdit &&
          (adding === "group" ? (
            <input
              autoFocus
              className={styles.newChip}
              value={newName}
              placeholder="Group name, e.g. Kitchen"
              onChange={(event) => setNewName(event.target.value)}
              onBlur={() => void addSub(category.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void addSub(category.id);
                if (event.key === "Escape") setAdding(null);
              }}
            />
          ) : (
            <button type="button" className={styles.link} onClick={() => (setNewName(""), setAdding("group"))}>
              Add a group
            </button>
          ))}
      </div>
      {canEdit && (
        <div className={styles.footer}>
          <button
            type="button"
            className={styles.delete}
            onClick={async () => {
              await act(() => api.deleteCategory(category.id));
              onDeleted();
            }}
          >
            Delete category
          </button>
          <Button
            variant="brand"
            size="medium"
            disabled={busy || name.trim() === category.name || name.trim().length < 2}
            onClick={async () => {
              setBusy(true);
              await act(() => api.updateCategory(category.id, { name: name.trim() }));
              setBusy(false);
            }}
          >
            Save
          </Button>
        </div>
      )}
    </Card>
  );
}

function AddCategory({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Add category"
      description="It appears in the shop menu once it has products. You can hide it until then."
      onClose={onClose}
    >
      <TextField
        label="Name"
        placeholder="For example: Frozen food"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className={styles.footer}>
        <span />
        <Button
          variant="brand"
          disabled={busy || name.trim().length < 2}
          onClick={async () => {
            setBusy(true);
            try {
              const { id } = await api.addCategory({ name: name.trim(), shown: false });
              onAdded(id);
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "We couldn't add it.");
              setBusy(false);
            }
          }}
        >
          Add category
        </Button>
      </div>
    </Modal>
  );
}

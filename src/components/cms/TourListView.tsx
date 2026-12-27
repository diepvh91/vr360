import React, { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Edit3,
  Eye,
  Layers,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { preloadThumbnailUrls } from '../../db/indexedDb';
import { TOUR_CATEGORIES, createNewTourTemplate } from '../../db/seedData';
import type { TourProject } from '../../types/vr';

interface TourListViewProps {
  tours: TourProject[];
  activeTourId: string;
  onCreateTour: (tour: TourProject) => Promise<void>;
  onUpdateTourMeta: (tour: TourProject) => Promise<void>;
  onManageScenes: (tourId: string) => void;
  onPreviewTour: (tourId: string) => void;
  onCloneTour: (tour: TourProject) => Promise<void>;
  onExportTourJson: (tour: TourProject) => Promise<void>;
  onDeleteTour: (tourId: string) => Promise<void>;
  onRestoreSampleTour: () => Promise<void>;
}

export const TourListView: React.FC<TourListViewProps> = ({
  tours,
  activeTourId,
  onCreateTour,
  onUpdateTourMeta,
  onManageScenes,
  onPreviewTour,
  onCloneTour,
  onExportTourJson,
  onDeleteTour,
  onRestoreSampleTour,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTour, setEditingTour] = useState<TourProject | null>(null);
  const [confirmDeleteTour, setConfirmDeleteTour] = useState<TourProject | null>(null);

  // Modal form fields
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(TOUR_CATEGORIES[0]);
  const [author, setAuthor] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    let active = true;
    const ids = tours.map((t) => t.thumbnailMediaId || t.scenes[0]?.panoramaMediaId);
    preloadThumbnailUrls(ids).then((urls) => {
      if (active) setThumbUrls(urls);
    });
    return () => {
      active = false;
    };
  }, [tours]);

  const filteredTours = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tours.filter((t) => {
      const matchCat = categoryFilter === 'all' || t.category === categoryFilter;
      const matchText =
        !q ||
        t.title.toLowerCase().includes(q) ||
        t.author.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q);
      return matchCat && matchText;
    });
  }, [tours, search, categoryFilter]);

  const openCreateModal = () => {
    setEditingTour(null);
    setTitle('');
    setCategory(TOUR_CATEGORIES[0]);
    setAuthor('Ban Quản lý Dự án VR360');
    setDescription('');
    setModalOpen(true);
  };

  const openEditModal = (tour: TourProject) => {
    setEditingTour(tour);
    setTitle(tour.title);
    setCategory(tour.category);
    setAuthor(tour.author);
    setDescription(tour.description);
    setModalOpen(true);
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    if (editingTour) {
      await onUpdateTourMeta({
        ...editingTour,
        title: title.trim(),
        category,
        author: author.trim() || 'Quản trị viên VR360',
        description: description.trim(),
      });
    } else {
      const created = createNewTourTemplate({
        title,
        category,
        author,
        description,
      });
      await onCreateTour(created);
    }
    setModalOpen(false);
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
    } catch {
      return iso;
    }
  };

  const hasSample = tours.some((t) => t.id === 'tour_dinh_cao_duong_sample');

  return (
    <div className="space-y-5">
      {/* Toolbar: Search, Category Filter, + Create Tour */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm kiếm tour theo tên, tác giả..."
              className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-[#6C5CE7] focus:outline-none"
          >
            <option value="all">Tất cả danh mục</option>
            {TOUR_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!hasSample && (
            <button
              type="button"
              onClick={onRestoreSampleTour}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Nạp lại Tour mẫu</span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo Tour mới</span>
          </button>
        </div>
      </div>

      {/* Horizontal Tour Cards List */}
      {filteredTours.length === 0 ? (
        <div className="rounded-xl bg-white border border-slate-200 p-12 text-center">
          <p className="text-base font-semibold text-slate-800">
            Không tìm thấy tour du lịch ảo nào phù hợp
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Thử thay đổi từ khóa tìm kiếm hoặc tạo một dự án tour 360° mới.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo Tour mới ngay</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredTours.map((tour) => {
            const thumbId = tour.thumbnailMediaId || tour.scenes[0]?.panoramaMediaId;
            const thumbUrl = thumbId ? thumbUrls[thumbId] : undefined;
            const hotspotCount = tour.scenes.reduce((a, s) => a + s.hotspots.length, 0);
            const poiCount = tour.scenes.reduce((a, s) => a + s.pois.length, 0);
            const isActive = tour.id === activeTourId;

            return (
              <div
                key={tour.id}
                className={`rounded-xl bg-white border p-4 flex flex-col lg:flex-row lg:items-center gap-4 transition-colors ${
                  isActive ? 'border-[#6C5CE7]' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Thumbnail */}
                <div className="relative w-full lg:w-52 h-32 rounded-lg overflow-hidden bg-slate-100 shrink-0">
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt={tour.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-400">
                      <Layers className="w-7 h-7 mb-1" />
                      <span className="text-xs font-medium">Chưa có ảnh 360°</span>
                    </div>
                  )}
                </div>

                {/* Metadata & Description */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <h3 className="text-base font-bold text-slate-900 truncate">
                      {tour.title}
                    </h3>
                    {isActive && (
                      <span className="text-xs font-semibold text-[#6C5CE7]">
                        Đang thao tác
                      </span>
                    )}
                  </div>

                  {/* Clean unboxed metadata with typographic separators */}
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span>{tour.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>Tác giả: {tour.author}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Ngày tạo: {formatDate(tour.createdAt)}
                    </span>
                  </div>

                  {tour.description && (
                    <p className="mt-2 text-xs text-slate-600 line-clamp-2 max-w-3xl leading-relaxed">
                      {tour.description}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-slate-700 font-mono tabular-nums">
                    <span>{tour.scenes.length} Phòng</span>
                    <span>{hotspotCount} Hotspots</span>
                    <span>{poiCount} POIs</span>
                    <span>{(tour.views || 0).toLocaleString('vi-VN')} Lượt xem</span>
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="flex flex-wrap lg:flex-col xl:flex-row items-center gap-1.5 shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                  <button
                    type="button"
                    onClick={() => onManageScenes(tour.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-3 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Quản lý phòng</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onPreviewTour(tour.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#6C5CE7]" />
                    <span>Xem trước</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditModal(tour)}
                    className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                    title="Sửa thông tin tour"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onCloneTour(tour)}
                    className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                    title="Nhân bản tour"
                  >
                    <Copy className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onExportTourJson(tour)}
                    className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                    title="Xuất dữ liệu sao lưu (.JSON)"
                  >
                    <Download className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTour(tour)}
                    className="p-2 rounded-lg border border-slate-200 hover:bg-red-50 hover:border-red-200 text-slate-500 hover:text-red-600"
                    title="Xóa tour"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Tour Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">
                {editingTour ? 'Chỉnh sửa thông tin Tour' : 'Tạo Tour du lịch ảo mới'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitModal} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tên Tour / Di tích *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ví dụ: Bảo tàng Mỹ thuật Việt Nam 360°"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Danh mục
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
                  >
                    {TOUR_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tác giả / Đơn vị thực hiện
                  </label>
                  <input
                    type="text"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="Ban Quản lý Di sản"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Mô tả tổng quan
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Giới thiệu ngắn gọn về công trình, di tích hoặc không gian 360°..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-4 py-2 text-sm font-semibold text-white"
                >
                  {editingTour ? 'Cập nhật Tour' : 'Tạo Tour mới'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {confirmDeleteTour && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setConfirmDeleteTour(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-slate-900">Xác nhận xóa Tour</h3>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Bạn có chắc chắn muốn xóa dự án{' '}
              <span className="font-semibold text-slate-900">
                "{confirmDeleteTour.title}"
              </span>
              ? Toàn bộ các phòng, hotspot, POI và ảnh liên quan sẽ bị gỡ khỏi IndexedDB.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTour(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteTour(confirmDeleteTour.id);
                  setConfirmDeleteTour(null);
                }}
                className="rounded-lg bg-red-600 hover:bg-red-700 px-4 py-2 text-sm font-semibold text-white"
              >
                Xóa vĩnh viễn
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

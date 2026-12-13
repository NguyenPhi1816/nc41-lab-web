import { ExternalLink, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { LegalLayout, type LegalLang } from '@/components/LegalLayout';

const GOOGLE_USER_DATA_POLICY_URL =
  'https://developers.google.com/terms/api-services-user-data-policy';
const GOOGLE_PERMISSIONS_URL = 'https://myaccount.google.com/permissions';
const SUPPORT_EMAIL = 'nguyenphi1816@gmail.com';

export function PrivacyPolicyPage() {
  const [lang, setLang] = useState<LegalLang>('en');

  if (lang === 'vi') {
    return (
      <LegalLayout
        title="Chính sách Quyền riêng tư (Privacy Policy)"
        subtitle="Cách NC41 Lab truy cập, sử dụng và bảo vệ dữ liệu tài khoản Google cũng như thư viện ảnh của bạn."
        lastUpdated="December 2026"
        lang={lang}
        onLangChange={setLang}
        activePage="privacy"
      >
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">
            1. Giới thiệu về ứng dụng
          </h2>
          <p>
            <strong className="text-white">NC41 Lab</strong> là ứng dụng chỉnh
            sửa ảnh và giả lập màu film (film simulation photo editor) hoạt động
            trên nền tảng web. Bạn có thể sử dụng NC41 Lab ở chế độ khách (lưu
            trữ cục bộ trên trình duyệt) hoặc đăng nhập bằng tài khoản Google để
            đồng bộ công thức màu và sao lưu ảnh vào Google Drive cá nhân của
            chính bạn.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">
            2. Dữ liệu truy cập từ Google (OAuth Scopes)
          </h2>
          <p>
            Khi bạn chọn đăng nhập bằng Google, NC41 Lab chỉ yêu cầu đúng các
            quyền tối thiểu cần thiết sau đây:
          </p>
          <div className="space-y-3 rounded-2xl border border-[#262626] bg-[#121212] p-4">
            <div>
              <p className="font-mono-tech text-xs font-semibold text-white">
                openid · email · profile
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#B8B8B8]">
                Lấy mã định danh Google (Google ID), địa chỉ email đã xác minh,
                tên hiển thị và ảnh đại diện nhằm tạo và xác thực tài khoản NC41
                Lab của bạn.
              </p>
            </div>
            <div className="border-t border-[#262626] pt-3">
              <p className="font-mono-tech text-xs font-semibold text-white">
                https://www.googleapis.com/auth/drive.file
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#B8B8B8]">
                Chỉ cho phép ứng dụng tạo và quản lý đúng các thư mục riêng (
                <span className="font-mono-tech text-white">
                  NC41 Lab/originals
                </span>
                ,{' '}
                <span className="font-mono-tech text-white">
                  NC41 Lab/thumbnails
                </span>
                ) cùng các file ảnh/RAW do chính NC41 Lab tạo ra hoặc được bạn
                mở trong ứng dụng.{' '}
                <strong className="text-white">
                  NC41 Lab hoàn toàn không thể xem, đọc, chỉnh sửa hay xóa bất
                  kỳ file hoặc thư mục cá nhân nào khác trên Google Drive của
                  bạn.
                </strong>
              </p>
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">
            3. Mục đích sử dụng dữ liệu
          </h2>
          <ul className="list-disc space-y-2 pl-5 text-[#D4D4D4]">
            <li>
              Đồng bộ các công thức giả lập màu film (
              <span className="font-mono-tech text-white">CustomRecipe</span>)
              và thông số chỉnh ảnh không phá hủy (
              <span className="font-mono-tech text-white">PhotoEdit</span>) của
              riêng bạn trong cơ sở dữ liệu PostgreSQL (Neon).
            </li>
            <li>
              Tải lên, hiển thị và xóa ảnh gốc/RAW cùng ảnh thu nhỏ (thumbnail)
              trong thư mục{' '}
              <span className="font-mono-tech text-white">NC41 Lab</span> trên
              Google Drive cá nhân của bạn. Ứng dụng luôn hiển thị hộp thoại xác
              nhận rõ ràng trước khi xóa ảnh hoặc thay thế thumbnail cũ trên
              Google Drive.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">
            4. Tuân thủ Google API Services User Data Policy & Bảo mật
          </h2>
          <div className="rounded-2xl border border-[#2F2F2F] bg-[#121212] p-4">
            <div className="mb-2 flex items-center gap-2 text-white">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span className="text-xs font-semibold uppercase tracking-wide">
                Limited Use Disclosure
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#E5E5E5]">
              “NC41 Lab&apos;s use and transfer to any other app of information
              received from Google APIs will adhere to the{' '}
              <a
                href={GOOGLE_USER_DATA_POLICY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-white underline underline-offset-4"
              >
                Google API Services User Data Policy
                <ExternalLink className="h-3 w-3" />
              </a>
              , including the Limited Use requirements.”
            </p>
          </div>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              Chúng tôi <strong className="text-white">không bán</strong>, không
              cho thuê và không chia sẻ dữ liệu người dùng với bên thứ ba hoặc
              mạng quảng cáo.
            </li>
            <li>
              Chúng tôi <strong className="text-white">không sử dụng</strong>{' '}
              ảnh, file RAW hay bất kỳ dữ liệu nào từ Google của bạn để huấn
              luyện mô hình AI hoặc Machine Learning.
            </li>
            <li>
              Google OAuth access token{' '}
              <strong className="text-white">không bao giờ được lưu</strong>{' '}
              trong <span className="font-mono-tech">localStorage</span> hay
              trên máy chủ backend — token chỉ được giữ tạm trong bộ nhớ trình
              duyệt suốt phiên làm việc hiện tại.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">
            5. Quyền xóa dữ liệu & Thu hồi quyền truy cập
          </h2>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="text-white">Xóa ngay trong ứng dụng:</strong>{' '}
              Bạn có thể xóa từng ảnh (ở trang chủ, thư viện hoặc trình xem ảnh)
              hoặc chọn <em>Xóa thư viện Drive</em> trong bảng Tài khoản để xóa
              toàn bộ bản ghi và file trong thư mục NC41 Lab trên Google Drive.
            </li>
            <li>
              <strong className="text-white">
                Thu hồi quyền Google bất cứ lúc nào:
              </strong>{' '}
              Truy cập{' '}
              <a
                href={GOOGLE_PERMISSIONS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-white underline underline-offset-4"
              >
                myaccount.google.com/permissions
                <ExternalLink className="h-3 w-3" />
              </a>{' '}
              để thu hồi quyền truy cập của NC41 Lab.
            </li>
            <li>
              <strong className="text-white">
                Hỗ trợ & yêu cầu xóa tài khoản:
              </strong>{' '}
              Gửi email tới{' '}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="font-mono-tech text-white underline underline-offset-4"
              >
                {SUPPORT_EMAIL}
              </a>{' '}
              để yêu cầu xóa vĩnh viễn tài khoản và toàn bộ dữ liệu liên quan.
            </li>
          </ul>
          <p className="pt-2 text-xs text-[#9A9A9A]">
            Xem thêm{' '}
            <Link
              to="/terms"
              className="text-white underline underline-offset-4"
            >
              Điều khoản dịch vụ (Terms of Service)
            </Link>
            .
          </p>
        </section>
      </LegalLayout>
    );
  }

  return (
    <LegalLayout
      title="Privacy Policy"
      subtitle="How NC41 Lab accesses, uses, stores, and protects your Google account information and photo library."
      lastUpdated="December 2026"
      lang={lang}
      onLangChange={setLang}
      activePage="privacy"
    >
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">1. Overview</h2>
        <p>
          <strong className="text-white">NC41 Lab</strong> is a web-based film
          simulation photo editor. You may use NC41 Lab in local guest mode
          without signing in, or sign in with your Google Account to synchronize
          custom film recipes and store your photos directly in your own Google
          Drive.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          2. Google User Data We Access
        </h2>
        <p>
          When you sign in with Google, NC41 Lab requests only the minimum OAuth
          scopes required to provide its darkroom synchronization features:
        </p>
        <div className="space-y-3 rounded-2xl border border-[#262626] bg-[#121212] p-4">
          <div>
            <p className="font-mono-tech text-xs font-semibold text-white">
              openid · email · profile
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#B8B8B8]">
              Used to obtain your Google ID, verified email address, display
              name, and profile avatar to create and authenticate your NC41 Lab
              account.
            </p>
          </div>
          <div className="border-t border-[#262626] pt-3">
            <p className="font-mono-tech text-xs font-semibold text-white">
              https://www.googleapis.com/auth/drive.file
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#B8B8B8]">
              Strictly limited to creating and managing only the dedicated app
              folders (
              <span className="font-mono-tech text-white">
                NC41 Lab/originals
              </span>{' '}
              and{' '}
              <span className="font-mono-tech text-white">
                NC41 Lab/thumbnails
              </span>
              ) and the specific photo/RAW files created by NC41 Lab or opened
              by you inside the application.{' '}
              <strong className="text-white">
                NC41 Lab cannot view, read, modify, or delete any other personal
                files or folders in your Google Drive.
              </strong>
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          3. How We Use Your Data
        </h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Synchronize your custom film simulation recipes (
            <span className="font-mono-tech text-white">CustomRecipe</span>) and
            non-destructive photo edit parameters (
            <span className="font-mono-tech text-white">PhotoEdit</span>) in our
            PostgreSQL (Neon) database.
          </li>
          <li>
            Upload, preview, and delete original RAW/photo files and rendered
            thumbnails inside your personal{' '}
            <span className="font-mono-tech text-white">NC41 Lab</span> Google
            Drive folder. NC41 Lab always presents an explicit confirmation
            dialog before deleting files or replacing an existing thumbnail on
            Google Drive.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          4. Google API Services User Data Policy & Security Commitments
        </h2>
        <div className="rounded-2xl border border-[#2F2F2F] bg-[#121212] p-4">
          <div className="mb-2 flex items-center gap-2 text-white">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span className="text-xs font-semibold uppercase tracking-wide">
              Limited Use Disclosure
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[#E5E5E5]">
            NC41 Lab&apos;s use and transfer to any other app of information
            received from Google APIs will adhere to the{' '}
            <a
              href={GOOGLE_USER_DATA_POLICY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-white underline underline-offset-4"
            >
              Google API Services User Data Policy
              <ExternalLink className="h-3 w-3" />
            </a>
            , including the Limited Use requirements.
          </p>
        </div>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="text-white">No sale or ad sharing:</strong> We
            never sell, rent, or transfer your Google user data or photos to
            third parties, data brokers, or advertising networks.
          </li>
          <li>
            <strong className="text-white">No AI/ML training:</strong> We never
            use your photos, RAW files, recipes, or Google account data to train
            generalized artificial intelligence or machine learning models.
          </li>
          <li>
            <strong className="text-white">
              In-memory Google token handling:
            </strong>{' '}
            Google OAuth access tokens are never persisted in browser{' '}
            <span className="font-mono-tech">localStorage</span> or stored on
            our backend servers—they are held strictly in active browser memory
            for the duration of your session.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          5. Data Deletion, Access Revocation & Contact
        </h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="text-white">In-app deletion:</strong> You may
            delete individual photos from the Home, Library, or Viewer screens,
            or clear your entire NC41 Lab Drive library from the Account panel
            at any time.
          </li>
          <li>
            <strong className="text-white">Revoke Google access:</strong> You
            can revoke NC41 Lab&apos;s access to your Google Account and Google
            Drive at any time via{' '}
            <a
              href={GOOGLE_PERMISSIONS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-white underline underline-offset-4"
            >
              Google Account Permissions
              <ExternalLink className="h-3 w-3" />
            </a>
            .
          </li>
          <li>
            <strong className="text-white">
              Account deletion & support:
            </strong>{' '}
            To request complete deletion of your NC41 Lab account and database
            records, or for privacy inquiries, contact{' '}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-mono-tech text-white underline underline-offset-4"
            >
              {SUPPORT_EMAIL}
            </a>
            .
          </li>
        </ul>
        <p className="pt-2 text-xs text-[#9A9A9A]">
          Please also review our{' '}
          <Link to="/terms" className="text-white underline underline-offset-4">
            Terms of Service
          </Link>
          .
        </p>
      </section>
    </LegalLayout>
  );
}

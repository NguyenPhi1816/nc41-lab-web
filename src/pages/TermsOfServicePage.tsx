import { useState } from 'react';
import { Link } from 'react-router-dom';

import { LegalLayout, type LegalLang } from '@/components/LegalLayout';

const SUPPORT_EMAIL = 'nguyenphi1816@gmail.com';

export function TermsOfServicePage() {
  const [lang, setLang] = useState<LegalLang>('en');

  if (lang === 'vi') {
    return (
      <LegalLayout
        title="Điều khoản Dịch vụ (Terms of Service)"
        subtitle="Các điều khoản sử dụng ứng dụng chỉnh ảnh giả lập màu film NC41 Lab."
        lastUpdated="December 2026"
        lang={lang}
        onLangChange={setLang}
        activePage="terms"
      >
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">
            1. Chấp nhận điều khoản
          </h2>
          <p>
            Khi truy cập hoặc sử dụng <strong className="text-white">NC41 Lab</strong>,
            bạn đồng ý tuân thủ các Điều khoản Dịch vụ này cũng như{' '}
            <Link
              to="/privacy"
              className="text-white underline underline-offset-4"
            >
              Chính sách Quyền riêng tư (Privacy Policy)
            </Link>{' '}
            của chúng tôi. Nếu bạn không đồng ý với bất kỳ nội dung nào, vui
            lòng ngừng sử dụng ứng dụng.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">
            2. Quyền sở hữu nội dung & Lưu trữ Google Drive
          </h2>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="text-white">
                Bạn giữ toàn quyền sở hữu nội dung:
              </strong>{' '}
              Toàn bộ ảnh, file RAW và công thức giả lập màu film (
              <span className="font-mono-tech text-white">CustomRecipe</span>)
              do bạn tải lên hoặc tạo trong NC41 Lab đều hoàn toàn thuộc quyền
              sở hữu của bạn.
            </li>
            <li>
              <strong className="text-white">
                Lưu trữ trên Google Drive cá nhân:
              </strong>{' '}
              Khi đăng nhập bằng Google, ảnh gốc và thumbnail được lưu trực tiếp
              vào thư mục{' '}
              <span className="font-mono-tech text-white">NC41 Lab</span> trên
              Google Drive cá nhân của bạn và tính vào dung lượng lưu trữ Google
              Drive của bạn.
            </li>
            <li>
              <strong className="text-white">Trách nhiệm sao lưu:</strong> NC41
              Lab là công cụ xử lý và đồng bộ ảnh; bạn tự chịu trách nhiệm duy
              trì bản sao lưu riêng cho các file ảnh gốc/RAW quan trọng.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">
            3. Quy định sử dụng hợp lệ
          </h2>
          <p>Bạn cam kết sử dụng NC41 Lab đúng mục đích hợp pháp và không:</p>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              Tải lên nội dung vi phạm pháp luật, vi phạm bản quyền hoặc chứa mã
              độc.
            </li>
            <li>
              Cố gắng khai thác lỗ hổng, lạm dụng API, can thiệp trái phép vào
              dịch vụ hoặc tài khoản của người dùng khác.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">
            4. Miễn trừ trách nhiệm
          </h2>
          <p>
            NC41 Lab được cung cấp theo nguyên trạng (“as is”). Chúng tôi nỗ lực
            duy trì dịch vụ ổn định nhưng không chịu trách nhiệm đối với bất kỳ
            thiệt hại hoặc gián đoạn nào phát sinh từ:
          </p>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              Sự cố hoặc gián đoạn từ các dịch vụ bên thứ ba (bao gồm Google
              Drive, Google OAuth, Neon PostgreSQL, nhà cung cấp hạ tầng hoặc
              kết nối mạng của bạn).
            </li>
            <li>
              Việc mất file sau khi bạn đã trực tiếp xác nhận xóa ảnh, xóa toàn
              bộ thư viện hoặc thay thế thumbnail cũ trên Google Drive.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">
            5. Thay đổi điều khoản & Liên hệ
          </h2>
          <p>
            Chúng tôi có thể cập nhật Điều khoản Dịch vụ này khi ứng dụng phát
            triển thêm tính năng mới. Mọi thắc mắc hoặc yêu cầu hỗ trợ vui lòng
            liên hệ:{' '}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-mono-tech text-white underline underline-offset-4"
            >
              {SUPPORT_EMAIL}
            </a>
            .
          </p>
        </section>
      </LegalLayout>
    );
  }

  return (
    <LegalLayout
      title="Terms of Service"
      subtitle="Terms governing your use of the NC41 Lab film simulation photo editor."
      lastUpdated="December 2026"
      lang={lang}
      onLangChange={setLang}
      activePage="terms"
    >
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          1. Acceptance of Terms
        </h2>
        <p>
          By accessing or using <strong className="text-white">NC41 Lab</strong>,
          you agree to be bound by these Terms of Service and our{' '}
          <Link
            to="/privacy"
            className="text-white underline underline-offset-4"
          >
            Privacy Policy
          </Link>
          . If you do not agree with these terms, please discontinue use of the
          application.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          2. Content Ownership & Google Drive Storage
        </h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="text-white">You retain full ownership:</strong>{' '}
            You retain 100% ownership and intellectual property rights over all
            photos, RAW files, and custom film simulation recipes (
            <span className="font-mono-tech text-white">CustomRecipe</span>) you
            import or create in NC41 Lab.
          </li>
          <li>
            <strong className="text-white">Personal Google Drive quota:</strong>{' '}
            When signed in with Google, original photo/RAW files and thumbnails
            are stored in your own personal Google Drive under the{' '}
            <span className="font-mono-tech text-white">NC41 Lab</span> folder
            and count toward your personal Google Drive storage quota.
          </li>
          <li>
            <strong className="text-white">Backup responsibility:</strong> You
            are solely responsible for maintaining independent backups of your
            important original photographs and RAW files.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          3. Acceptable Use
        </h2>
        <p>
          You agree to use NC41 Lab only for lawful personal or creative photo
          editing purposes and not to:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Upload unlawful, infringing, or malicious files through the
            application.
          </li>
          <li>
            Attempt to disrupt, reverse-engineer, abuse API rate limits, or gain
            unauthorized access to NC41 Lab services or other users&apos;
            accounts.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          4. Disclaimers & Limitation of Liability
        </h2>
        <p>
          NC41 Lab is provided on an &ldquo;as is&rdquo; and &ldquo;as
          available&rdquo; basis without warranties of any kind. To the maximum
          extent permitted by law, NC41 Lab is not liable for any damages or data
          loss resulting from:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Outages, quota limits, or interruptions in third-party services
            (including Google Drive, Google OAuth, Neon PostgreSQL, hosting
            infrastructure, or your network connection).
          </li>
          <li>
            Permanent file removal after you explicitly confirm deletion of a
            photo, clearing of your library, or replacement of a thumbnail on
            Google Drive.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          5. Changes & Contact
        </h2>
        <p>
          We may update these Terms of Service from time to time as NC41 Lab
          evolves. For questions, support, or legal inquiries, please contact{' '}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="font-mono-tech text-white underline underline-offset-4"
          >
            {SUPPORT_EMAIL}
          </a>
          .
        </p>
      </section>
    </LegalLayout>
  );
}

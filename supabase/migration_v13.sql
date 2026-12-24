-- Migration v13: Tambahkan tipe soal baru 'ai_trap_essay' (Essay tersembunyi jebakan Agent AI yang dapat bernilai negatif)
ALTER TYPE public.question_type ADD VALUE IF NOT EXISTS 'ai_trap_essay';

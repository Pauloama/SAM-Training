# SAM Training

> **Criação:** Esse projeto foi um experimento realizado através de um prompt curto utilizado no Antigravity, seu objetivo era testar e validar a capacidade de criação da IDE e do Gemini 3.8 Flash(Modelo utilizado). O prompt utilizado foi "Olá, seguinte, eu quero que você faça um sistema API RESTful em C#/.NET, utilizando de ASP.NET, Entity Framework, Postgres,  com padrões de MVC e Repository Pattern. Quero que a interface do frontend seja construída em React e React Native e que você utilize Python e Pytorch se necessário, pois o core do sistema será realizar fine tuning do modelo SAM 3. A ideia desse sistema é que ele, através da interface web e mobile, em um modelo fintech de design, receba imagens e classificação dessas imagens, essas imagens por usa vez serão usadas, junto com suas respectivas categorias, para realizar fine tuning do modelo SAM 3 para que ele consiga classificar imagens do tipo inserido."

Plataforma full-stack para gerenciar datasets de imagens de ativos financeiros, executar fine-tuning em PyTorch de um modelo de segmentação e classificação guiado por prompts (`SAM3FintechClassifier`) e consultar inferências por meio de interfaces **Web (React)**, **Mobile (React Native)** e uma **API REST (.NET 10)**.

> **Nota sobre o modelo:** o pipeline de ML utiliza o adaptador `SAM3FintechClassifier` em PyTorch (backbone `ResNet-18` pré-treinado com camada residual PEFT, `PromptEncoder` com fusão via *Multi-Head Cross-Attention*, `MaskDecoder`, cabeçote de IoU e classificador *mask-guided* com `LayerNorm`). Ele não baixa automaticamente os pesos proprietários do Meta SAM 3; quando o serviço FastAPI e o Python local não estão disponíveis, a API sinaliza explicitamente `usedFallback: true` na resposta.

---

## Funcionalidades

- **Autenticação & Segurança:** login com JWT (`HS256`), header `X-Worker-Api-Key` (comparação em tempo constante) para comunicação com o motor de ML, CORS configurável, proteção contra *Path Traversal*, validação de imagens por *magic bytes* (PNG/JPEG/WebP, rejeitando SVGs) e extração automática de `width`/`height` reais.
- **Gestão de Datasets:** CRUD de categorias, upload em lote (`multipart/form-data`) com commit em batch, particionamento `Train` / `Validation` / `Test`, filtros, paginação no servidor, estatísticas e score de saúde do dataset.
- **Treinamento & Observabilidade:** exportação de manifesto JSON por job, disparo automático para o microserviço FastAPI (ou claim atômico `POST /api/training/jobs/claim` via worker daemon), streaming em tempo real de métricas e logs via **SignalR (`/hubs/training`)**, histórico em tabela dedicada `training_logs` e **Health Checks (`/health`)**.
- **Core de Machine Learning (`ml-engine`):** microserviço **FastAPI** com cache LRU de checkpoints em memória/GPU, *data augmentation* sincronizada (flip horizontal, rotação e *color jitter*), suporte dinâmico a qualquer número de classes salvas no `.pt` e geração de máscara RGBA PNG transparente real.
- **Dashboard Web (`frontend-web`):** login JWT, drag-and-drop real, anotação interativa de *bounding box*, geração de amostras demo em PNG real via `<canvas>`, streaming SignalR, seletor de checkpoints, overlay real da máscara com controle de opacidade, probabilidades de todas as classes e layout responsivo.
- **Aplicativo Mobile (`frontend-mobile`):** captura real via câmera e galeria (`expo-image-picker`), overlay da máscara de segmentação na inferência, banner explícito de status offline e modal para configurar IP da API na rede local e credenciais JWT.
- **Testes Automatizados:** suíte de integração `.NET` (`xUnit` + `WebApplicationFactory`) e testes PyTorch/FastAPI (`pytest`).

---

## Arquitetura

```mermaid
flowchart LR
    Web["React + Vite + SignalR"] -->|JWT / WebSocket| API["ASP.NET Core API (:5000)"]
    Mobile["React Native + Expo"] -->|JWT / Multipart| API
    API --> DB[("PostgreSQL 16 ou SQLite")]
    API --> Storage[("storage/")]
    API -->|HTTP + X-Worker-Api-Key| ML["FastAPI ML Engine (:8000)"]
    ML --> PyTorch["PyTorch SAM3FintechClassifier"]
    ML -->|Webhooks + Checkpoints| API
    ML --> Storage
    Worker["worker.py (opcional/daemon)"] -.->|POST /claim| API
```

### Componentes

| Componente | Localização | Responsabilidade |
|---|---|---|
| Domínio | [`backend/SamTraining.Core`](backend/SamTraining.Core) | Entidades (`Category`, `DatasetImage`, `TrainingJob`, `TrainingMetric`, `TrainingLog`, `InferencePrediction`), DTOs com validação, enums e interfaces |
| API | [`backend/SamTraining.Api`](backend/SamTraining.Api) | Controllers REST, JWT Auth, SignalR Hub (`/hubs/training`), Health Checks (`/health`), `GlobalExceptionMiddleware` (RFC 7807) e Swagger |
| Infraestrutura | [`backend/SamTraining.Infrastructure`](backend/SamTraining.Infrastructure) | EF Core + Migrations PostgreSQL, Repository Pattern + Unit of Work, `ImageValidationHelper`, storage seguro e clientes HTTP para o ML Engine |
| Testes Backend | [`backend/SamTraining.Tests`](backend/SamTraining.Tests) | Testes de integração (`xUnit` + `WebApplicationFactory`) cobrindo Auth, Path Traversal, upload e claim atômico |
| ML Engine | [`ml-engine`](ml-engine) | Servidor FastAPI (`server.py`), adaptador PyTorch (`models/sam3_adapter.py`), dataset com augmentation, trainer, inferência, worker e testes (`pytest`) |
| Web | [`frontend-web`](frontend-web) | Dashboard React/Vite com proxy reverso (Vite em dev, Nginx em Docker) |
| Mobile | [`frontend-mobile`](frontend-mobile) | App React Native/Expo com câmera, galeria e configuração de endpoint LAN |
| Dados locais | [`storage`](storage) | Uploads, máscaras PNG, checkpoints `.pt` e manifestos JSON |

---

## Tecnologias

- **Backend:** C#, ASP.NET Core (.NET 10), Entity Framework Core 10, SignalR, JWT Bearer, PostgreSQL 16 (ou SQLite local), xUnit.
- **ML:** Python 3.11+, PyTorch, Torchvision, FastAPI, Uvicorn, Pillow, NumPy, Pytest.
- **Web:** React 19, Vite 8, `@microsoft/signalr`, Lucide React, Nginx.
- **Mobile:** React Native 0.76, Expo 52, `expo-image-picker`, TypeScript.
- **Infraestrutura:** Docker e Docker Compose.

---

## Categorias iniciais (Seed)

O banco é inicializado automaticamente com cinco categorias:

1. `Credit Card` (`FIN-CC-01`)
2. `Identity Document (RG/CNH)` (`KYC-ID-02`)
3. `Fiscal Invoice / Receipt` (`FIN-REC-03`)
4. `Banknote / Currency` (`FIN-CASH-04`)
5. `Contract Signature Check` (`LEG-SIG-05`)

Novas categorias podem ser criadas via interface ou API (e treinadas dinamicamente sem limite fixo de classes). Categorias com imagens vinculadas não podem ser removidas.

---

## Pré-requisitos

Para executar localmente:

- [.NET 10 SDK](https://dotnet.microsoft.com/download)
- [Node.js](https://nodejs.org/) (v18+) e npm
- [Python 3.11+](https://www.python.org/)
- PostgreSQL 16 local **ou** SQLite (zero-install em dev) **ou** Docker Desktop

Para rodar apenas em containers, Docker Desktop com Docker Compose é suficiente.

---

## Obtendo o projeto

```powershell
git clone https://github.com/pauloama/sam-training.git
cd sam-training
```

---

## Configuração

### Banco de dados

Em [`backend/SamTraining.Api/appsettings.json`](backend/SamTraining.Api/appsettings.json), o provedor padrão é `PostgreSql` (com migrations EF Core aplicadas automaticamente no startup via `MigrateAsync()`):

```json
{
  "DatabaseProvider": "PostgreSql",
  "ConnectionStrings": {
    "DefaultConnection": "Host=localhost;Port=5432;Database=sam_training_db;Username=postgres;Password=postgres"
  }
}
```

Para desenvolvimento local sem PostgreSQL, altere `"DatabaseProvider"` para `"Sqlite"`.

### Segurança e Credenciais

Credenciais padrão de desenvolvimento (definidas em `appsettings.json` e sobrescritas por variáveis de ambiente em produção/Docker via `.env`):

| Perfil / Uso | Credencial padrão (dev) |
|---|---|
| Admin (Web / Mobile / API) | `admin` / `FintechSam3!` |
| Analyst | `analyst` / `AnalystSam3!` |
| Worker / FastAPI ML Engine | Header `X-Worker-Api-Key: sam3-internal-worker-key-dev` |

> Antes de subir em produção, copie [`.env.example`](.env.example) para `.env` e altere `JWT_SECRET`, `ADMIN_PASSWORD`, `WORKER_API_KEY` e `POSTGRES_PASSWORD`.

### Storage compartilhado

O caminho padrão local é `../../storage` (resolvido para a pasta `storage/` na raiz do repositório), garantindo que a API .NET e o ML Engine Python acessem os mesmos uploads, máscaras, manifestos e checkpoints:

```text
storage/
├── uploads/       # imagens validadas (PNG/JPG/WebP)
├── masks/         # máscaras RGBA PNG geradas na inferência
├── checkpoints/   # pesos treinados (.pt)
└── exports/       # manifestos JSON por job
```

### Proxy e URL da API

- **Web (dev):** o [`vite.config.js`](frontend-web/vite.config.js) redireciona `/api`, `/hubs` (WebSocket) e `/health` para `http://localhost:5000`.
- **Web (Docker):** o [`frontend-web/nginx.conf`](frontend-web/nginx.conf) faz proxy reverso de `/api/`, `/hubs/` e `/health` para `http://backend:5000`.
- **Mobile:** usa `http://10.0.2.2:5000/api` no Android Emulator e `http://localhost:5000/api` no iOS Simulator. Em dispositivo físico na rede Wi-Fi, toque em **⚙️ Configure** no topo do app para informar o IP local da máquina (`http://192.168.x.x:5000/api`).

---

## Executando localmente

Instale as dependências antes da primeira execução:

```powershell
dotnet restore backend\SamTraining.slnx
npm install --prefix frontend-web
npm install --prefix frontend-mobile
python -m pip install -r ml-engine\requirements.txt
```

Em terminais separados, inicie os serviços:

```powershell
# Terminal 1 - Microserviço ML FastAPI (:8000)
python -m uvicorn server:app --app-dir ml-engine --host 0.0.0.0 --port 8000

# Terminal 2 - API Backend .NET (:5000)
dotnet run --project backend\SamTraining.Api

# Terminal 3 - Dashboard Web React (:5173)
npm run dev --prefix frontend-web

# Terminal 4 - Mobile Expo (opcional)
npm start --prefix frontend-mobile
```

*(Opcionalmente, se preferir rodar o worker em modo polling separado em vez do disparo HTTP via FastAPI: `python ml-engine\worker.py --daemon --api-url http://localhost:5000`.)*

Endereços locais:

| Serviço | URL |
|---|---|
| API RESTful | http://localhost:5000 |
| Swagger OpenAPI | http://localhost:5000/swagger |
| Health Check (DB + ML) | http://localhost:5000/health |
| SignalR Hub | ws://localhost:5000/hubs/training |
| FastAPI ML Engine | http://localhost:8000/health |
| Web (Vite Dev) | http://localhost:5173 |

---

## Executando com Docker Compose

1. Copie o template de variáveis de ambiente e ajuste suas senhas:

```powershell
Copy-Item .env.example .env
```

2. Suba todos os serviços (PostgreSQL 16, FastAPI ML Engine, API .NET 10 e React/Nginx):

```powershell
docker compose up --build
```

Serviços publicados:

| Serviço | Porta |
|---|---:|
| Web / Nginx Proxy | 3000 |
| API (.NET 10) | 5000 |
| ML Engine (FastAPI) | 8000 |
| PostgreSQL 16 | 5432 |

Para suporte a GPU NVIDIA CUDA no container `ml-engine`, descomente o bloco `deploy.resources.reservations.devices` em [`docker-compose.yml`](docker-compose.yml).

Para encerrar:

```powershell
docker compose down
```

---

## Fluxo de treinamento e inferência

1. Autentique-se via `POST /api/auth/login` (ou pela tela de login do Web/Mobile).
2. Crie/selecione uma categoria e envie imagens raster (PNG/JPEG/WebP) para `POST /api/images/upload` com split e *bounding box* opcional.
3. Enfileire um treinamento em `POST /api/training/jobs` com os hiperparâmetros desejados (`epochs`, `batchSize`, `learningRate`, `freezeBackbone`).
4. A API exporta `storage/exports/<job-id>/sam_dataset_manifest.json` e dispara `POST /train` no FastAPI ML Engine (ou aguarda claim atômico em `POST /api/training/jobs/claim`).
5. A cada época, o PyTorch envia métricas (`trainLoss`, `valLoss`, `accuracy`, `meanIoU`) e logs para a API, que persiste no banco e transmite em tempo real via SignalR.
6. Ao concluir, o melhor checkpoint `.pt` é salvo em `storage/checkpoints/` e disponibilizado em `GET /api/training/models`.
7. Em `POST /api/inference/predict`, a API encaminha a imagem, o prompt opcional e o checkpoint selecionado para o FastAPI, retornando categoria, confiança, probabilidades de todas as classes, IoU estimado, *bounding box* e máscara RGBA PNG em base64.

---

## API REST

Documentação interativa disponível em [`http://localhost:5000/swagger`](http://localhost:5000/swagger).

### Autenticação e Saúde

| Método | Endpoint | Auth | Descrição |
|---|---|---|---|
| POST | `/api/auth/login` | Público | Autentica credenciais e retorna JWT Bearer |
| GET | `/api/auth/me` | JWT | Retorna usuário e perfil autenticados |
| GET | `/health` | Público | Status detalhado do banco de dados e do FastAPI ML Engine |

### Categorias

| Método | Endpoint | Auth | Descrição |
|---|---|---|---|
| GET | `/api/categories` | JWT | Lista categorias com contagem via projeção SQL |
| GET | `/api/categories/{id}` | JWT | Consulta categoria por ID |
| POST | `/api/categories` | JWT | Cria nova categoria |
| DELETE | `/api/categories/{id}` | JWT | Remove categoria sem imagens associadas |

### Imagens e Dataset

| Método | Endpoint | Auth | Descrição |
|---|---|---|---|
| GET | `/api/images` | JWT | Lista paginada (`page`, `pageSize`, `categoryId`, `split`, `source`) |
| GET | `/api/images/{id}` | JWT | Consulta metadados de uma imagem |
| GET | `/api/images/stats` | JWT | Estatísticas e score de saúde do dataset |
| POST | `/api/images/upload` | JWT | Upload em lote `multipart/form-data` (limite 50 MB, validação por magic bytes) |
| GET | `/api/images/raw/{filePath}` | Público | Streaming seguro de imagem/máscara (`X-Content-Type-Options: nosniff`) |
| DELETE | `/api/images/{id}` | JWT | Remove imagem do banco e do disco |

### Treinamento

| Método | Endpoint | Auth | Descrição |
|---|---|---|---|
| GET | `/api/training/jobs` | JWT | Lista jobs recentes |
| GET | `/api/training/jobs/{id}` | JWT | Detalhes do job, métricas e logs |
| POST | `/api/training/jobs` | JWT | Enfileira novo job de fine-tuning |
| POST | `/api/training/jobs/claim` | Worker Key | Claim atômico do próximo job `Queued` → `Running` |
| GET | `/api/training/jobs/pending` | Worker Key | Consulta próximo job na fila |
| POST | `/api/training/jobs/{id}/progress` | Worker Key | Webhook de época/métricas (dispara SignalR) |
| POST | `/api/training/jobs/{id}/complete` | Worker Key | Finaliza job e registra checkpoint `.pt` |
| POST | `/api/training/jobs/{id}/fail` | Worker Key | Registra falha e mensagem de erro |
| GET | `/api/training/models` | JWT | Lista checkpoints treinados disponíveis |

### Inferência

| Método | Endpoint | Auth | Descrição |
|---|---|---|---|
| POST | `/api/inference/predict` | JWT | Recebe `file`, `promptJson` opcional e `checkpointJobId` opcional |
| GET | `/api/inference/history` | JWT | Histórico de predições realizadas |

---

## Testes Automatizados e Build

```powershell
# Testes de integração Backend (.NET xUnit + WebApplicationFactory)
dotnet test backend\SamTraining.slnx

# Testes PyTorch + FastAPI ML Engine
python -m pytest -v ml-engine\tests\test_ml_engine.py

# Build e lint do Frontend Web
npm run build --prefix frontend-web
npm run lint --prefix frontend-web
```

---

## Estrutura do repositório

```text
sam-training/
├── backend/
│   ├── SamTraining.Core/
│   ├── SamTraining.Infrastructure/     # inclui Migrations/ PostgreSQL
│   ├── SamTraining.Api/                # Controllers, Security, Hubs, HealthChecks, Middleware
│   ├── SamTraining.Tests/              # Suite de integração xUnit
│   └── SamTraining.slnx
├── frontend-web/                       # React 19 + Vite + SignalR + nginx.conf
├── frontend-mobile/                    # React Native + Expo Camera/Gallery
├── ml-engine/                          # FastAPI server.py, models/, dataset/, training/, tests/
├── storage/
├── docker-compose.yml
└── .env.example
```

---

## Licença

Nenhum arquivo de licença foi definido no repositório. Adicione um arquivo `LICENSE` antes de distribuir o projeto publicamente.

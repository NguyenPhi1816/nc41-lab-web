cmake_minimum_required(VERSION 3.22.1)
project("nc41_raw_wasm")

# Path to shared C++ core (mounted at /cpp in Docker or passed via -DCPP_SHARED_DIR=...)
if(NOT DEFINED CPP_SHARED_DIR)
    set(CPP_SHARED_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../nc41-lab-react-native/modules/nc41-engine/cpp")
endif()
set(LIBRAW_DIR "${CPP_SHARED_DIR}/libraw")

if(NOT EXISTS "${LIBRAW_DIR}/libraw/libraw.h")
    message(FATAL_ERROR
        "LibRaw source not found at ${LIBRAW_DIR}. "
        "Ensure nc41-lab-react-native/modules/nc41-engine/cpp/libraw exists."
    )
endif()

set(LIBRAW_SRCS "")
if(EXISTS "${LIBRAW_DIR}/Makefile.am")
    file(READ "${LIBRAW_DIR}/Makefile.am" MAKEFILE_CONTENT)
    string(REGEX MATCHALL "src/[a-zA-Z0-9_/-]+\\.cpp" RAW_MATCHES "${MAKEFILE_CONTENT}")
    list(REMOVE_DUPLICATES RAW_MATCHES)
    foreach(REL_SRC ${RAW_MATCHES})
        if(EXISTS "${LIBRAW_DIR}/${REL_SRC}")
            list(APPEND LIBRAW_SRCS "${LIBRAW_DIR}/${REL_SRC}")
        endif()
    endforeach()
endif()

if(NOT LIBRAW_SRCS)
    file(GLOB_RECURSE LIBRAW_SRCS "${LIBRAW_DIR}/src/*.cpp")
endif()

list(FILTER LIBRAW_SRCS EXCLUDE REGEX ".*dngsdk_glue\\.cpp$")
list(FILTER LIBRAW_SRCS EXCLUDE REGEX ".*rawspeed_glue\\.cpp$")
list(FILTER LIBRAW_SRCS EXCLUDE REGEX ".*rawspeed3_glue\\.cpp$")
list(FILTER LIBRAW_SRCS EXCLUDE REGEX ".*libraw_c_api\\.cpp$")

add_library(libraw_static STATIC ${LIBRAW_SRCS})
target_include_directories(libraw_static PUBLIC
    "${LIBRAW_DIR}"
    "${LIBRAW_DIR}/libraw"
)
target_compile_definitions(libraw_static PUBLIC
    LIBRAW_NODLL
    LIBRAW_NOTHREADS
    NO_JASPER
    NO_LCMS
)
target_compile_features(libraw_static PRIVATE cxx_std_17)
target_compile_options(libraw_static PRIVATE
    -O3
    -fexceptions
    -Wno-deprecated-declarations
    -Wno-narrowing
    -Wno-format-security
)

add_executable(nc41_raw
    "${CPP_SHARED_DIR}/raw_core.cpp"
    "${CMAKE_CURRENT_SOURCE_DIR}/nc41_wasm.cpp"
)
target_include_directories(nc41_raw PRIVATE
    "${CPP_SHARED_DIR}"
    "${LIBRAW_DIR}"
    "${LIBRAW_DIR}/libraw"
)
target_compile_features(nc41_raw PRIVATE cxx_std_17)
target_compile_options(nc41_raw PRIVATE
    -O3
    -fexceptions
    -Wno-deprecated-declarations
)
target_link_libraries(nc41_raw PRIVATE libraw_static)

set_target_properties(nc41_raw PROPERTIES
    OUTPUT_NAME "nc41_raw"
    SUFFIX ".js"
)

target_link_options(nc41_raw PRIVATE
    -O3
    -fexceptions
    -sMODULARIZE=1
    -sEXPORT_ES6=1
    -sEXPORT_NAME=createNc41Wasm
    -sENVIRONMENT=worker
    -sSTACK_SIZE=8388608
    -sINITIAL_MEMORY=134217728
    -sALLOW_MEMORY_GROWTH=1
    -sMAXIMUM_MEMORY=2147483648
    -sFILESYSTEM=1
    -sEXPORTED_FUNCTIONS=['_malloc','_free']
    -sEXPORTED_RUNTIME_METHODS=['FS','UTF8ToString','HEAPU8','HEAPU16']
)

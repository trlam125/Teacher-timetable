#include <jni.h>
#include <algorithm>
#include <atomic>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include "ortools/sat/cp_model.pb.h"
#include "ortools/sat/cp_model_solver.h"
#include "ortools/sat/model.h"
#include "ortools/sat/sat_parameters.pb.h"
#include "ortools/util/time_limit.h"
#include "ortools/base/version.h"

namespace {
std::mutex mutex;
std::atomic<jlong> next_id{1};
std::unordered_map<jlong, std::shared_ptr<std::atomic<bool>>> handles;
std::shared_ptr<std::atomic<bool>> get(jlong id) {
  std::lock_guard<std::mutex> lock(mutex);
  auto found = handles.find(id);
  return found == handles.end() ? nullptr : found->second;
}
std::string bytes(JNIEnv* env, jbyteArray input) {
  std::string output(env->GetArrayLength(input), '\0');
  env->GetByteArrayRegion(input, 0, output.size(), reinterpret_cast<jbyte*>(output.data()));
  return output;
}
void fail(JNIEnv* env, const char* message) {
  env->ThrowNew(env->FindClass("java/lang/IllegalStateException"), message);
}
}

extern "C" JNIEXPORT jstring JNICALL
Java_vn_smarttkb_offline_NativeCpSat_version(JNIEnv* env, jclass) {
  return env->NewStringUTF(operations_research::OrToolsVersionString().c_str());
}
extern "C" JNIEXPORT jlong JNICALL
Java_vn_smarttkb_offline_NativeCpSat_create(JNIEnv*, jclass) {
  auto id = next_id.fetch_add(1);
  std::lock_guard<std::mutex> lock(mutex);
  handles.emplace(id, std::make_shared<std::atomic<bool>>(false));
  return id;
}
extern "C" JNIEXPORT void JNICALL
Java_vn_smarttkb_offline_NativeCpSat_cancel(JNIEnv*, jclass, jlong id) {
  if (auto state = get(id)) state->store(true);
}
extern "C" JNIEXPORT void JNICALL
Java_vn_smarttkb_offline_NativeCpSat_release(JNIEnv*, jclass, jlong id) {
  std::lock_guard<std::mutex> lock(mutex);
  handles.erase(id);
}
extern "C" JNIEXPORT jbyteArray JNICALL
Java_vn_smarttkb_offline_NativeCpSat_solveBytes(
    JNIEnv* env, jclass, jlong id, jbyteArray input, jbyteArray parameters) {
  using namespace operations_research;
  using namespace operations_research::sat;
  auto cancelled = get(id);
  if (!cancelled) { fail(env, "Unknown CP-SAT handle"); return nullptr; }
  try {
    CpModelProto model_proto;
    SatParameters params;
    if (!model_proto.ParseFromString(bytes(env, input)) || !params.ParseFromString(bytes(env, parameters))) {
      fail(env, "Invalid CP-SAT protobuf"); return nullptr;
    }
    // Bound native worker memory on mobile; Python's cpu_count can include all cores.
    params.set_num_search_workers(std::min(4, std::max(1, params.num_search_workers())));
    params.set_log_search_progress(false);
    Model model;
    model.Add(NewSatParameters(params));
    model.GetOrCreate<TimeLimit>()->RegisterExternalBooleanAsLimit(cancelled.get());
    const auto response = SolveCpModel(model_proto, &model).SerializeAsString();
    auto output = env->NewByteArray(response.size());
    if (output) env->SetByteArrayRegion(output, 0, response.size(), reinterpret_cast<const jbyte*>(response.data()));
    return output;
  } catch (const std::exception& error) {
    fail(env, error.what()); return nullptr;
  }
}
